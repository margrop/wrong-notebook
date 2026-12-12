"use client";

import { NotebookEntryRedirect } from "@/components/notebook/notebook-entry-redirect";

/** 兼容旧路径 /exams：组卷与试卷列表已收口到具体错题本的「组卷打印」Tab */
export default function ExamsPage() {
    return <NotebookEntryRedirect targetSubpath="exams" />;
}
