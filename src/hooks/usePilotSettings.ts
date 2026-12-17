import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';

/**
 * Payday, POPIA consent and "setup finished" for the pilot.
 *
 * Read with their own query, not through useUserSettings: these columns are
 * new, and if the migration hasn't reached a database yet a combined select
 * would fail and take income, currency and everything else down with it.
 * Here a failed read just means "not available", and a copy in
 * localStorage keeps the consent screen and setup from repeating on every
 * visit until the columns exist.
 */

export interface PilotSettings {
  paydayDay: number | null;
  consentVersion: string | null;
  consentAt: string | null;
  onboardingDoneAt: string | null;
}

interface Row {
  payday_day: number | null;
  popia_consent_version: string | null;
  popia_consent_at: string | null;
  onboarding_done_at: string | null;
}

const EMPTY: PilotSettings = {
  paydayDay: null,
  consentVersion: null,
  consentAt: null,
  onboardingDoneAt: null,
};

const localKey = (userId: string) => `bw_pilot_settings_${userId}`;

function readLocal(userId: string): Partial<PilotSettings> {
  try {
    return JSON.parse(localStorage.getItem(localKey(userId)) || '{}') as Partial<PilotSettings>;
  } catch {
    return {};
  }
}

function writeLocal(userId: string, value: PilotSettings) {
  try {
    localStorage.setItem(localKey(userId), JSON.stringify(value));
  } catch {
    /* private mode / quota: the database copy is the real one anyway */
  }
}

// One shared copy for every mounted hook (the consent gate, the setup and
// Overview all read it at once).
let cachedUser: string | null = null;
let cached: PilotSettings | null = null;
let cachedAvailable = true;
let inflight: Promise<void> | null = null;
const subscribers = new Set<() => void>();

async function load(userId: string, force = false): Promise<void> {
  if (cachedUser !== userId) {
    cachedUser = userId;
    cached = null;
    inflight = null;
  }
  if (!force && cached) return;
  if (!force && inflight) return inflight;
  inflight = (async () => {
    const local = readLocal(userId);
    const { data, error } = await supabase
      .from('user_settings')
      .select('payday_day, popia_consent_version, popia_consent_at, onboarding_done_at')
      .eq('user_id', userId)
      .maybeSingle();
    if (error) {
      // Most likely the columns don't exist yet. Fall back to this device.
      console.warn('[pilot settings] read failed, using this device only:', error.message);
      cachedAvailable = false;
      cached = { ...EMPTY, ...local };
    } else {
      cachedAvailable = true;
      const row = (data as Row | null) ?? null;
      cached = {
        paydayDay: row?.payday_day ?? local.paydayDay ?? null,
        consentVersion: row?.popia_consent_version ?? local.consentVersion ?? null,
        consentAt: row?.popia_consent_at ?? local.consentAt ?? null,
        onboardingDoneAt: row?.onboarding_done_at ?? local.onboardingDoneAt ?? null,
      };
    }
    inflight = null;
    subscribers.forEach((fn) => fn());
  })();
  return inflight;
}

export function usePilotSettings() {
  const { user } = useAuth();
  const [, setTick] = useState(0);
  const ready = !!user && cachedUser === user.id && cached !== null;

  useEffect(() => {
    if (!user) return;
    const notify = () => setTick((n) => n + 1);
    subscribers.add(notify);
    void load(user.id);
    return () => {
      subscribers.delete(notify);
    };
  }, [user]);

  const update = useCallback(
    async (patch: Partial<PilotSettings>): Promise<{ error: string | null }> => {
      if (!user) return { error: 'Not signed in' };
      const next: PilotSettings = { ...(cached ?? EMPTY), ...patch };
      // Save on this device first so the screen moves on even if the
      // database write fails; the next successful write catches it up.
      writeLocal(user.id, next);
      cached = next;
      subscribers.forEach((fn) => fn());
      const row: Record<string, unknown> = { user_id: user.id };
      if (patch.paydayDay !== undefined) row.payday_day = patch.paydayDay;
      if (patch.consentVersion !== undefined) row.popia_consent_version = patch.consentVersion;
      if (patch.consentAt !== undefined) row.popia_consent_at = patch.consentAt;
      if (patch.onboardingDoneAt !== undefined) row.onboarding_done_at = patch.onboardingDoneAt;
      const { error } = await supabase
        .from('user_settings')
        .upsert(row, { onConflict: 'user_id' });
      if (error) {
        console.warn('[pilot settings] save failed, kept on this device:', error.message);
        cachedAvailable = false;
        return { error: error.message };
      }
      cachedAvailable = true;
      return { error: null };
    },
    [user],
  );

  return {
    ready,
    /** False when the database doesn't have these columns yet. */
    available: cachedAvailable,
    settings: ready ? (cached as PilotSettings) : EMPTY,
    update,
  };
}
