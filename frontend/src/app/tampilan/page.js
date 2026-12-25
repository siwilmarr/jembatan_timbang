"use client";

import { useEffect, useState } from "react";
import PageWrapper from "../../components/PageWrapper";
import AppearanceSettings from "../../components/AppearanceSettings";

export default function TampilanPage() {
  const [user, setUser] = useState(null);

  useEffect(() => {
    try {
      setUser(JSON.parse(localStorage.getItem("user_info") || "null"));
    } catch {
      setUser(null);
    }
  }, []);

  return (
    <PageWrapper>
      <AppearanceSettings isAdmin={user?.roles?.includes("Admin")} />
    </PageWrapper>
  );
}
