// POST /api/admin/recipes/:id/cover — an admin (ADMIN_EMAILS) replaces a
// recipe's cover with an uploaded image: multipart field `image`, at most
// 5 MB, JPEG/PNG/WebP by magic bytes. 204 on success. Anyone else, and an
// unknown recipe, get 404. See docs/specs/recipes/video-recipes.md.
import { getRecipeCoverKey, setRecipeCoverKey } from "@project/domain";
import { deleteAttachment, MAX_ATTACHMENT_BYTES, uploadAttachment } from "@project/services";
import { isAdminSession } from "../../../../../../lib/admin-session";
import { imageTypeFromBytes } from "../../../../../../lib/image-type";

export const runtime = "nodejs";

function errorResponse(code: string, message: string, status: number) {
  return Response.json({ error: { code, message } }, { status });
}
const notFound = () => errorResponse("NOT_FOUND", "Not found.", 404);

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await isAdminSession())) return notFound();
  const { id } = await params;

  let previousKey: string | null | undefined;
  try {
    previousKey = await getRecipeCoverKey(id);
  } catch (error) {
    console.error("Unable to load recipe for cover change:", error);
    return errorResponse("INTERNAL_ERROR", "Unable to change the cover.", 500);
  }
  if (previousKey === undefined) return errorResponse("NOT_FOUND", "Recipe not found.", 404);

  let image: FormDataEntryValue | null;
  try {
    image = (await request.formData()).get("image");
  } catch {
    return errorResponse("INVALID_REQUEST", "Send the image as multipart form data.", 400);
  }
  if (!(image instanceof File) || image.size === 0) {
    return errorResponse("INVALID_REQUEST", "Choose an image to upload.", 400);
  }
  if (image.size > MAX_ATTACHMENT_BYTES) {
    return errorResponse("FILE_TOO_LARGE", "The image must be 5 MB or smaller.", 413);
  }
  const bytes = new Uint8Array(await image.arrayBuffer());
  const type = imageTypeFromBytes(bytes);
  if (!type) {
    return errorResponse("UNSUPPORTED_MEDIA_TYPE", "Use a JPEG, PNG or WebP image.", 400);
  }

  let key: string;
  try {
    key = await uploadAttachment(
      id,
      `cover-${Date.now()}.${type.extension}`,
      type.mime,
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
    );
  } catch (error) {
    console.error("Unable to store recipe cover:", error);
    return errorResponse("STORAGE_UNAVAILABLE", "Image storage is unavailable. Try again later.", 503);
  }

  try {
    if (!(await setRecipeCoverKey(id, key))) {
      await deleteAttachment(key).catch(() => undefined);
      return errorResponse("NOT_FOUND", "Recipe not found.", 404);
    }
  } catch (error) {
    console.error("Unable to save recipe cover:", error);
    await deleteAttachment(key).catch(() => undefined);
    return errorResponse("INTERNAL_ERROR", "Unable to change the cover.", 500);
  }

  // The old blob is no longer referenced; removing it is best effort.
  if (previousKey && previousKey !== key) {
    await deleteAttachment(previousKey).catch((error: unknown) =>
      console.warn("Unable to delete the replaced cover:", error instanceof Error ? error.message : "unknown"),
    );
  }
  return new Response(null, { status: 204 });
}
