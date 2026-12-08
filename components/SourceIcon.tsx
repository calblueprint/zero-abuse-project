"use client";

import { useState } from "react";
import Image from "next/image";
import styled from "styled-components";

const COLORS = ["#1e5aa8", "#34476d", "#0f5132", "#a12a2a", "#8c5a1a"];

function faviconUrl(baseUrl: string | null): string | null {
  if (!baseUrl) return null;
  try {
    const url = new URL(baseUrl);
    return url.protocol === "https:" || url.protocol === "http:"
      ? `${url.origin}/favicon.ico`
      : null;
  } catch {
    return null;
  }
}

export default function SourceIcon({
  name,
  baseUrl = null,
  domain,
  size = 20,
}: {
  name?: string | null;
  baseUrl?: string | null;
  domain?: string;
  size?: 16 | 20 | 32;
}) {
  const iconUrl = size === 16 ? null : faviconUrl(baseUrl);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const label = name?.trim() || domain || "?";
  const colorKey = domain || label;
  const color =
    COLORS[
      Array.from(colorKey).reduce((sum, char) => sum + char.charCodeAt(0), 0) %
        COLORS.length
    ];

  return (
    <Mark $size={size} $color={color} aria-hidden="true">
      {iconUrl && failedUrl !== iconUrl ? (
        <Image
          src={iconUrl}
          alt=""
          width={size}
          height={size}
          unoptimized
          onError={() => setFailedUrl(iconUrl)}
        />
      ) : (
        Array.from(label)[0].toUpperCase()
      )}
    </Mark>
  );
}

const Mark = styled.span<{ $size: number; $color: string }>`
  display: inline-flex;
  flex: 0 0 ${({ $size }) => $size}px;
  align-items: center;
  justify-content: center;
  width: ${({ $size }) => $size}px;
  height: ${({ $size }) => $size}px;
  overflow: hidden;
  border: ${({ $size }) =>
    $size === 16 ? "1.5px solid #fff" : "1px solid rgba(0, 0, 0, 0.08)"};
  border-radius: 50%;
  background: ${({ $color }) => $color};
  color: #fff;
  font-size: ${({ $size }) => ($size === 16 ? 8.8 : $size === 32 ? 13 : 11)}px;
  font-weight: 600;
  line-height: 1;

  img {
    width: 100%;
    height: 100%;
    object-fit: contain;
    background: #fff;
  }
`;
