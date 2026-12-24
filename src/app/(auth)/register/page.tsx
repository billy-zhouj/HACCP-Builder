import { Suspense } from "react";
import AuthPanel from "@/components/AuthPanel";

export default function RegisterPage() {
  return (
    <Suspense fallback={null}>
      <AuthPanel initialTab="register" />
    </Suspense>
  );
}
