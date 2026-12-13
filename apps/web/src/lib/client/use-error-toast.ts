"use client";

import { useEffect } from "react";
import { toast } from "sonner";

/**
 * Shows a failed action as a toast instead of a red line inside the page.
 * Keep an inline message only where the error belongs next to a field, or
 * replaces the content the page could not load.
 */
export function useErrorToast(message: string | null | undefined) {
  useEffect(() => {
    // The message doubles as the id, so the same error never stacks twice.
    if (message) toast.error(message, { id: message });
  }, [message]);
}
