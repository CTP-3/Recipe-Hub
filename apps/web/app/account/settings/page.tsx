// Settings (/account/settings): Profile, Preferences and Data for the
// signed-in user. Signed-out visitors go to Account to log in.
import { redirect } from "next/navigation";
import { currentUserId } from "@project/auth";
import { getAccountSettings } from "@project/domain";
import SettingsScreen from "../../../components/account/SettingsScreen";
import { authConfigured } from "../../../lib/session";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const userId = authConfigured() ? await currentUserId().catch(() => null) : null;
  const settings = userId ? await getAccountSettings(userId) : null;
  if (!settings) redirect("/account");
  return (
    <SettingsScreen
      initial={{
        name: settings.name ?? "",
        email: settings.email ?? "",
        units: settings.units,
        defaultServings: settings.defaultServings,
      }}
    />
  );
}
