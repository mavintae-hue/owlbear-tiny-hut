"use client";

import React, { useState } from "react";
import DownedOverlay from "./DownedOverlay";
import { decodeJsonFromUrl } from "@/lib/obrSync";
import { DownedEvent } from "@/lib/types";

export default function DownedClient() {
  const [event] = useState<DownedEvent | null>(() => {
    if (typeof window === "undefined") return null;
    const raw = new URLSearchParams(window.location.search).get("d");
    return raw ? decodeJsonFromUrl<DownedEvent>(raw) : null;
  });

  return <DownedOverlay event={event} />;
}
