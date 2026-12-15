import { MAX_PREVIEW_MESSAGE, type PreviewResponse } from "./protocol";

/**
 * Tell the explorer server how a default preview ended, so the MCP server can list failing
 * previews. Best-effort: a lost report only means an agent sees the component as unchecked.
 */
export function reportPreviewStatus(
  app: string,
  componentId: string,
  message: PreviewResponse,
  token: string,
): void {
  if (message.type !== "rendered" && message.type !== "error") return;
  const body =
    message.type === "rendered"
      ? { app, componentId, status: "rendered" }
      : {
          app,
          componentId,
          status: "error",
          message: message.message?.slice(0, MAX_PREVIEW_MESSAGE),
          failurePhase: message.failurePhase,
          setupAction: message.setupAction,
        };
  fetch("/dslinter/preview-status", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Dslinter-Token": token },
    body: JSON.stringify(body),
    keepalive: true,
  }).catch(() => {});
}
