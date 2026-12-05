// The blob storage adapter. Uploads and downloads attachments from Azure Blob
// Storage (or Azurite locally). Files live in blob storage, not in the database.
import { log } from "@project/log";
import { BlobServiceClient } from "@azure/storage-blob";

const CONNECTION_STRING = process.env.AZURE_STORAGE_CONNECTION_STRING ?? "UseDevelopmentStorage=true";
const CONTAINER = "attachments";
export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024; // 5 MB

// True when blob storage answers and the attachments container exists.
export async function storageAvailable(): Promise<boolean> {
  try {
    const client = BlobServiceClient.fromConnectionString(CONNECTION_STRING);
    await client.getContainerClient(CONTAINER).getProperties();
    return true;
  } catch {
    return false;
  }
}

// Creates a safe blob name from an item id and filename.
export function safeBlobName(itemId: string, filename: string): string {
  const safe = filename
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .replace(/\.\./g, "")
    .replace(/[/\\]/g, "_")
    .slice(0, 100)
    || "file";
  return `${itemId}/${safe}`;
}

// Uploads bytes to the attachments container (creating it if needed) and
// returns the blob name to store in the database.
export async function uploadAttachment(
  itemId: string,
  filename: string,
  contentType: string,
  data: ArrayBuffer
): Promise<string> {
  const blobName = safeBlobName(itemId, filename);
  const client = BlobServiceClient.fromConnectionString(CONNECTION_STRING);
  const container = client.getContainerClient(CONTAINER);
  await container.createIfNotExists();
  const blockBlob = container.getBlockBlobClient(blobName);
  await blockBlob.uploadData(data, { blobHTTPHeaders: { blobContentType: contentType } });
  log.info({ blobName, bytes: data.byteLength }, "uploaded blob");
  return blobName;
}

// Downloads a blob. Returns null when it does not exist; other storage errors
// are logged and rethrown.
export async function downloadAttachment(
  blobName: string
): Promise<{ data: Uint8Array; contentType: string } | null> {
  try {
    const client = BlobServiceClient.fromConnectionString(CONNECTION_STRING);
    const blockBlob = client.getContainerClient(CONTAINER).getBlockBlobClient(blobName);
    const res = await blockBlob.download(0);
    const data = new Uint8Array(await streamToBuffer(res.readableStreamBody!));
    return { data, contentType: res.contentType ?? "application/octet-stream" };
  } catch (error) {
    if (isStorageNotFound(error)) return null;
    log.error(
      { blobName, error: error instanceof Error ? error.message : "unknown" },
      "blob download failed",
    );
    throw error;
  }
}

// Recognises the Azure SDK's various 'not found' error shapes.
function isStorageNotFound(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const statusCode = "statusCode" in error ? error.statusCode : undefined;
  const code = "code" in error ? error.code : undefined;
  return (
    statusCode === 404 ||
    code === "BlobNotFound" ||
    code === "ContainerNotFound"
  );
}

// Deletes a blob; does nothing if it is already gone.
export async function deleteAttachment(blobName: string): Promise<void> {
  const client = BlobServiceClient.fromConnectionString(CONNECTION_STRING);
  const blockBlob = client.getContainerClient(CONTAINER).getBlockBlobClient(blobName);
  await blockBlob.deleteIfExists();
}

// Reads a Node stream fully into one Buffer.
async function streamToBuffer(stream: NodeJS.ReadableStream): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks);
}