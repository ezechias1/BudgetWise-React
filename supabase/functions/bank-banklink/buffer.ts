// Banklink's toolkit expects Node's Buffer to be there. Load this first.
import { Buffer } from "node:buffer";
(globalThis as { Buffer?: unknown }).Buffer ??= Buffer;
