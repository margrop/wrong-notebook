"use client";

import { NotebookEntryRedirect } from "@/components/notebook/notebook-entry-redirect";

/** 兼容旧路径 /review：复习已收口到具体错题本的「在线巩固」Tab */
export default function ReviewPage() {
    return <NotebookEntryRedirect targetSubpath="study?mode=review" />;
}
