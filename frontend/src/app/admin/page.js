"use client";

import { useEffect, useState } from "react";
import AdminPanel from "../../components/AdminPanel";
import { canEditMaster } from "../../utils/access";
import PageWrapper from "../../components/PageWrapper";

export default function AdminPage() {
  const [userRole, setUserRole] = useState(null);

  useEffect(() => {
    try {
      setUserRole(JSON.parse(localStorage.getItem("user_info") || "{}")?.roles || []);
    } catch {
      setUserRole([]);
    }
  }, []);

  if (userRole === null) return null;

  return (
    <PageWrapper allow={canEditMaster}>
      <AdminPanel userRole={userRole} />
    </PageWrapper>
  );
}
