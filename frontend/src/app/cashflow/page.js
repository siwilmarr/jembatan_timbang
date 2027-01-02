"use client";

import { useEffect, useState } from "react";
import { db } from "../../components/../db/db";
import { API_BASE_URL } from "../../components/../config/env";
import PageWrapper from "../../components/PageWrapper";
import { canViewCash } from "../../utils/access";
import CashflowDashboard from "../../components/CashflowDashboard";

export default function CashflowPage() {
  const [user, setUser] = useState(null);

  useEffect(() => {
    try {
      const savedUser = JSON.parse(localStorage.getItem("user_info") || "null");
      setUser(savedUser);
    } catch {
      setUser(null);
    }
  }, []);

  return (
    <PageWrapper allow={canViewCash}>
      <CashflowDashboard
        userRole={user?.roles}
        userWarehouse={{ id: user?.warehouse_id, name: user?.warehouse_name }}
      />
    </PageWrapper>
  );
}
