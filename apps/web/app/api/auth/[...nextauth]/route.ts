// Auth.js endpoints (/api/auth/*): Google sign-in redirect, callback, session
// and sign-out. All of the logic lives in @project/auth.

import { handlers } from "@project/auth";

export const { GET, POST } = handlers;
