import { Notice } from "@/components/ui/notice";
import type { ActionFailure } from "./action-result";

/** API or validation failure, with each field issue listed. Renders nothing when there is no failure. */
export function ActionNotice({ failure }: Readonly<{ failure: ActionFailure | null | undefined }>) {
  if (!failure) return null;
  return (
    <Notice tone="danger">
      {failure.message}
      {failure.issues?.length ? (
        <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
          {failure.issues.map((issue) => (
            <li key={issue}>{issue}</li>
          ))}
        </ul>
      ) : null}
    </Notice>
  );
}
