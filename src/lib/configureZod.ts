import { config } from 'zod';

// The production script policy forbids dynamic JS. Skip Zod's Function
// capability probe before any application schema is created or parsed.
config({ jitless: true });
