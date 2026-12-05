// Auth.js (NextAuth) setup: Google sign-in, with sessions stored in Postgres
// through the Prisma adapter. Exports the route handlers plus auth(),
// signIn() and signOut() for the rest of the app.

import { PrismaAdapter } from "@auth/prisma-adapter";
import NextAuth, { type DefaultSession } from "next-auth";
import Google from "next-auth/providers/google";
import { prisma } from "@project/db";

// Adds the database user id to the session type so session.user.id is typed.
declare module "next-auth" {
  interface Session {
    user: { id: string } & DefaultSession["user"];
  }
}

// The single Auth.js instance. Database sessions mean signing out on the
// server really ends the session.
export const { handlers, auth, signIn, signOut } = NextAuth({
  adapter: PrismaAdapter(prisma),
  providers: [Google],
  session: { strategy: "database" },
});
