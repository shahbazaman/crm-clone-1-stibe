"use client";
import { Suspense } from "react";
import MessagingInbox from "@/components/MessagingInbox";

export default function MessagingPage() {
  return (
    <Suspense>
      <MessagingInbox initialChannel="all" />
    </Suspense>
  );
}
