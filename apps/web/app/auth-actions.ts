"use server";

// Server actions that client components call to start Google sign-in.

import { signIn } from "@project/auth";

// Starts sign-in, then returns to /create?resumeSave=1 so
// RecipeCreator can finish saving the recipe parked in sessionStorage.
export async function signInToSaveGeneratedRecipe() {
  await signIn("google", {
    redirectTo: "/create?resumeSave=1",
  });
}
