"use client";
import { Suspense } from "react";
import MessagingInbox from "@/components/MessagingInbox";

export default function MessagesPage() {
  return (
    <Suspense>
      <MessagingInbox initialChannel="whatsapp" />
    </Suspense>
  );
}
