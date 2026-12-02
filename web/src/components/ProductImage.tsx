"use client";

import { useState } from "react";
import { Cpu } from "lucide-react";

interface ProductImageProps {
  src?: string | null;
  alt: string;
  className?: string;
  fallbackClassName?: string;
  loading?: "lazy" | "eager";
}

/** Muestra la imagen del producto y cae limpiamente al ícono <Cpu> si falla o es bloqueada. */
export function ProductImage({
  src,
  alt,
  className = "max-h-full max-w-full object-contain mix-blend-multiply",
  fallbackClassName = "h-6 w-6 text-ink-muted",
  loading,
}: ProductImageProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  if (!src || failedSrc === src) {
    return <Cpu className={fallbackClassName} />;
  }

  return (
    <img
      src={src}
      alt={alt}
      className={className}
      loading={loading}
      onError={() => setFailedSrc(src)}
    />
  );
}
