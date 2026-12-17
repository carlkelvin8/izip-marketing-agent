"use client";

import { useEffect } from "react";
import { Button, Notice } from "@/components/ui";

/** Keeps the menu usable when one page breaks. */
export default function PageError({ error, reset }: { error: Error; reset: () => void }) {
  useEffect(() => console.error(error), [error]);
  return (
    <Notice tone="bad" action={<Button onClick={reset}>Try again</Button>}>
      This page could not be shown. Your data is safe.
    </Notice>
  );
}
