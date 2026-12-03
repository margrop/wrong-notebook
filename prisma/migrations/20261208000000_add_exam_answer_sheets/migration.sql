-- 试卷拍照批改：记录打印定位二维码位置、整页作答照片与按题切出的作答区域
ALTER TABLE "ExamQuestion" ADD COLUMN "qrMarkers" TEXT;

CREATE TABLE "ExamAnswerSheet" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "paperId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "page" INTEGER NOT NULL,
    "image" TEXT NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "anchors" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ExamAnswerSheet_paperId_fkey" FOREIGN KEY ("paperId") REFERENCES "ExamPaper" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ExamAnswerSheet_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "ExamAnswerCrop" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sheetId" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "image" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'qr',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ExamAnswerCrop_sheetId_fkey" FOREIGN KEY ("sheetId") REFERENCES "ExamAnswerSheet" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ExamAnswerCrop_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "ExamQuestion" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "ExamAnswerSheet_paperId_page_key" ON "ExamAnswerSheet"("paperId", "page");
CREATE INDEX "ExamAnswerSheet_userId_idx" ON "ExamAnswerSheet"("userId");
CREATE UNIQUE INDEX "ExamAnswerCrop_sheetId_questionId_key" ON "ExamAnswerCrop"("sheetId", "questionId");
CREATE INDEX "ExamAnswerCrop_questionId_idx" ON "ExamAnswerCrop"("questionId");
