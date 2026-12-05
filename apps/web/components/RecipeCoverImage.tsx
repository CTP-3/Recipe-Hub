"use client";

// Recipe cover image that falls back to a short 'Cover image unavailable'
// note when there is no image or it fails to load.

import { useEffect, useState } from "react";

type Props = {
  src: string | null;
  alt: string;
  className: string;
  // Shown instead of the default text when there is no usable image.
  fallback?: React.ReactNode;
};

// Resets the fallback whenever the image source changes.
export default function RecipeCoverImage({ src, alt, className, fallback }: Props) {
  const [unavailable, setUnavailable] = useState(!src);

  useEffect(() => {
    setUnavailable(!src);
  }, [src]);

  if (!src || unavailable) {
    if (fallback) return <>{fallback}</>;
    return (
      <p className="text-sm text-ink-soft" role="status">
        Cover image unavailable.
      </p>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      className={className}
      onError={() => setUnavailable(true)}
    />
  );
}
