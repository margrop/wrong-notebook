-- 将存量管理员账号的「启用本人错题录入与管理」开关统一重置为关闭，与新账号默认行为保持一致
UPDATE "User" SET "adminOwnNotebookEnabled" = false WHERE "role" = 'admin';
