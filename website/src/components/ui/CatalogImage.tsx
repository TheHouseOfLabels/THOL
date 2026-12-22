"use client";

import { useState } from "react";
import Image, { type ImageProps } from "next/image";
import { FALLBACK_PRODUCT_IMAGE } from "@/lib/store-catalog-api";

export function CatalogImage({ src, alt, onError, ...rest }: ImageProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const srcKey = typeof src === "string" ? src : null;
  const effectiveSrc =
    !src || (srcKey !== null && failedSrc === srcKey)
      ? FALLBACK_PRODUCT_IMAGE
      : src;

  return (
    <Image
      {...rest}
      src={effectiveSrc}
      alt={alt}
      onError={(e) => {
        if (srcKey !== null && srcKey !== FALLBACK_PRODUCT_IMAGE) {
          setFailedSrc(srcKey);
        }
        onError?.(e);
      }}
    />
  );
}

