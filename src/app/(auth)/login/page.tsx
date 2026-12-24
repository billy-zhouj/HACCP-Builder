import { Suspense } from "react";
import AuthPanel from "@/components/AuthPanel";

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <AuthPanel initialTab="login" />
    </Suspense>
  );
}
