import { ImageResponse } from "next/og";
import { SITE_NAME } from "@/shared/seo";

// Next 14's Node OG renderer joins file: URLs as filesystem paths on Windows.
export const runtime = "edge";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OgImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          background: "linear-gradient(135deg, #0a3d37 0%, #0b7d70 100%)",
          color: "white",
          fontSize: 48,
          fontWeight: 700,
          padding: "0 80px",
          textAlign: "center",
        }}
      >
        <div style={{ fontSize: 24, letterSpacing: 6, opacity: 0.75 }}>{SITE_NAME.toUpperCase()}</div>
        <div style={{ marginTop: 24, lineHeight: 1.35 }}>
          食品安全管理体系
          <br />
          专业评价与持续改进平台
        </div>
      </div>
    ),
    { ...size }
  );
}
