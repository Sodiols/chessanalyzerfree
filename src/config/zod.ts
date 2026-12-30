import { z } from "zod";

// Zod compiles validators with eval when it can. The content security policy forbids that, so the probe is switched off.
z.config({ jitless: true });

export { z };
