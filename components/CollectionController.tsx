"use client";

import { useEffect, useState } from "react";
import { activity } from "../lib/client/activity.ts";
import type { CollectionView } from "../lib/domain/navigation.ts";
import type { StoredBook } from "../lib/types.ts";
import { useTranslations } from "./PreferencesProvider";

export default function CollectionController({
  view,
  series,
  onBooksChange,
}: {
  view: CollectionView;
  series: string | null;
  onBooksChange?: (books: StoredBook[]) => void;
}) {
  const t = useTranslations();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    let dispose: (() => void) | undefined;
    setFailed(false);
    const finish = activity.begin("Loading your library…");
    void import("../lib/client/collection")
      .then(({ mountCollection }) => {
        if (active) {
          dispose = mountCollection({ view, series, onBooksChange });
        }
      })
      .catch(() => {
        if (active) setFailed(true);
      })
      .finally(finish);
    return () => {
      active = false;
      finish();
      dispose?.();
    };
  }, [view, series, onBooksChange]);
  if (failed)
    return (
      <p className="collection-load-error form-error" role="alert">
        {t("Library controls could not load. Refresh the page to try again.")}
      </p>
    );
  return null;
}
