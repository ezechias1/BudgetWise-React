// Retired 18 Dec 2026: the app's Admin page is gone. Admin work (give Pro,
// take Pro, delete a user) now happens on the private Insight site through the
// insight_* database functions. The old code is in supabase/rollback/admin-actions.
Deno.serve(() =>
  new Response(JSON.stringify({ error: "This tool has moved to Insight." }), {
    status: 410,
    headers: { "Content-Type": "application/json" },
  }),
);
