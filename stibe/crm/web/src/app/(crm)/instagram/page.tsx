"use client";
import { Suspense } from "react";
import MessagingInbox from "@/components/MessagingInbox";

export default function InstagramPage() {
  return (
    <Suspense>
      <MessagingInbox initialChannel="instagram" />
    </Suspense>
  );
}
