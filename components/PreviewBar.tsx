"use client";

import { useEffect, useState } from "react";
import { PREVIEW_FLAG_COOKIE } from "@/lib/previewFlag";

/** Shown only to the admin's own browser while it previews the site behind Coming soon. */
export function PreviewBar() {
  const [on, setOn] = useState(false);
  useEffect(() => setOn(document.cookie.split("; ").some((c) => c.startsWith(`${PREVIEW_FLAG_COOKIE}=`))), []);
  if (!on) return null;
  return <div className="preview-bar" role="status">Preview: everyone else sees the Coming soon page</div>;
}
