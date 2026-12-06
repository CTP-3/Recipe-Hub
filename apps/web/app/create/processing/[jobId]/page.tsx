// Processing (/create/processing/:jobId): the progress of one recipe job,
// polled from the server, so a refresh picks up where it was. See
// components/create/JobProcessing.tsx.
import JobProcessing from "../../../../components/create/JobProcessing";
import { sessionUser } from "../../../../lib/session";

export const dynamic = "force-dynamic";

export default async function ProcessingPage({ params }: { params: Promise<{ jobId: string }> }) {
  const { jobId } = await params;
  const signedIn = Boolean(await sessionUser());
  return <JobProcessing jobId={jobId} signedIn={signedIn} />;
}
