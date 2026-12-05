// Explore (/): the home feed of published recipes. The server part only
// looks up the signed-in user for the avatar; the feed itself is client-side.
import ExploreFeed from "../components/explore/ExploreFeed";
import { sessionUser } from "../lib/session";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const user = await sessionUser();
  return <ExploreFeed avatar={user ? { name: user.name, image: user.image } : null} />;
}
