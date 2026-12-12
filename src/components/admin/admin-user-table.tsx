"use client";

import { useState } from "react";
import { ChevronDown, ChevronUp, Eye, UserRoundCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { useAdminViewAs } from "@/contexts/AdminViewAsContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useTimeZone } from "@/contexts/TimeZoneContext";
import { formatDateTime } from "@/lib/date-time";
import type { AdminUserStats } from "@/types/api";

/** 管理员仪表盘的用户列表：桌面端与移动端均支持一键切换学生视角，移动端首层展示核心指标 */
export function UserTable({ users, onViewDetail }: { users: AdminUserStats[]; onViewDetail: (userId: string) => void }) {
    const { timeZone } = useTimeZone()
    const { t } = useLanguage()
    const { switchViewingAs, switching } = useAdminViewAs()
    const [expandedId, setExpandedId] = useState<string | null>(null)

    const canSwitchTo = (user: AdminUserStats) => user.role !== "admin" && user.isActive;
    const switchLabel = t.admin?.viewAs?.switchTo || "Switch view";

    return (
        <div className="space-y-3">
            {/* 桌面端表格：平板竖屏保持卡片，宽屏表格可横向滚动，避免操作列被裁切 */}
            <div className="hidden lg:block border rounded-lg overflow-x-auto" data-testid="admin-user-table">
                <table className="w-full min-w-[960px] text-sm">
                    <thead className="bg-muted/50">
                        <tr>
                            <th className="text-left p-3 font-medium">{t.admin?.dashboard?.userName || "Username"}</th>
                            <th className="text-left p-3 font-medium">{t.admin?.dashboard?.email || "Email"}</th>
                            <th className="text-center p-3 font-medium">{t.admin?.dashboard?.notebooks || "Notebooks"}</th>
                            <th className="text-center p-3 font-medium">{t.admin?.dashboard?.errors || "Errors"}</th>
                            <th className="text-center p-3 font-medium">{t.admin?.dashboard?.recent7Days || "Last 7 Days"}</th>
                            <th className="text-center p-3 font-medium">{t.admin?.dashboard?.masteryRate || "Mastery Rate"}</th>
                            <th className="text-center p-3 font-medium">{t.admin?.dashboard?.masteryNew || "To Review"}</th>
                            <th className="text-center p-3 font-medium">{t.admin?.dashboard?.practice || "Practice"}</th>
                            <th className="text-center p-3 font-medium">{t.admin?.dashboard?.status || "Status"}</th>
                            <th className="text-center p-3 font-medium">{t.admin?.dashboard?.registeredAt || "Registered At"}</th>
                            <th className="text-center p-3 font-medium">{t.admin?.dashboard?.actions || "Actions"}</th>
                        </tr>
                    </thead>
                    <tbody>
                        {users.map((user) => (
                            <tr key={user.id} className="border-t hover:bg-muted/30 transition-colors">
                                <td className="p-3">
                                    <div className="flex items-center gap-2">
                                        <span className="font-medium">{user.name || "N/A"}</span>
                                        {user.role === "admin" && (
                                            <Badge variant="default" className="text-xs">{t.admin?.admin || "Admin"}</Badge>
                                        )}
                                    </div>
                                </td>
                                <td className="p-3 text-muted-foreground">{user.email}</td>
                                <td className="p-3 text-center">{user.notebookCount}</td>
                                <td className="p-3 text-center font-medium">{user.errorCount}</td>
                                <td className="p-3 text-center text-orange-600 dark:text-orange-400">+{user.recentErrorCount}</td>
                                <td className="p-3 text-center">{user.masteryRate}%</td>
                                <td className="p-3 text-center text-red-500">{user.dueReviewCount}</td>
                                <td className="p-3 text-center">{user.practiceCount}</td>
                                <td className="p-3 text-center">
                                    <Badge variant={user.isActive ? "default" : "destructive"} className="text-xs">
                                        {user.isActive ? (t.admin?.active || "Active") : (t.admin?.disabled || "Disabled")}
                                    </Badge>
                                </td>
                                <td className="p-3 text-center text-muted-foreground text-xs">
                                    {formatDateTime(user.createdAt, 'yyyy-MM-dd', timeZone)}
                                </td>
                                <td className="p-3 text-center">
                                    <div className="inline-flex items-center gap-1">
                                        {canSwitchTo(user) && (
                                            <Button
                                                variant="outline"
                                                size="sm"
                                                disabled={switching}
                                                data-testid={`switch-view-as-desktop-${user.id}`}
                                                onClick={() => void switchViewingAs(user.id)}
                                                title={switchLabel}
                                            >
                                                <UserRoundCheck className="h-4 w-4 mr-1" />
                                                {switchLabel}
                                            </Button>
                                        )}
                                        <Button
                                            variant="ghost"
                                            size="sm"
                                            onClick={() => onViewDetail(user.id)}
                                            title={t.admin?.dashboard?.viewDetail || "View Detail"}
                                        >
                                            <Eye className="h-4 w-4" />
                                        </Button>
                                    </div>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>

            {/* 移动端卡片（含 768~1023px 平板竖屏）：首层展示待复习/近7天新增/掌握率三项核心指标 */}
            <div className="lg:hidden space-y-3" data-testid="admin-user-cards">
                {users.map((user) => (
                    <Card key={user.id} className="border-0 shadow-sm">
                        <CardContent className="p-4">
                            <div
                                className="flex justify-between items-start cursor-pointer"
                                onClick={() => setExpandedId(expandedId === user.id ? null : user.id)}
                            >
                                <div className="space-y-1">
                                    <div className="flex items-center gap-2">
                                        <span className="font-medium">{user.name || "N/A"}</span>
                                        {user.role === "admin" && (
                                            <Badge variant="default" className="text-xs">{t.admin?.admin || "Admin"}</Badge>
                                        )}
                                    </div>
                                    <div className="text-sm text-muted-foreground">{user.email}</div>
                                </div>
                                <div className="flex items-center gap-2">
                                    <Badge variant={user.isActive ? "default" : "destructive"} className="text-xs">
                                        {user.isActive ? (t.admin?.active || "Active") : (t.admin?.disabled || "Disabled")}
                                    </Badge>
                                    {expandedId === user.id ? (
                                        <ChevronUp className="h-4 w-4 text-muted-foreground" />
                                    ) : (
                                        <ChevronDown className="h-4 w-4 text-muted-foreground" />
                                    )}
                                </div>
                            </div>

                            {/* 首层核心学习指标，无需展开即可直接查看 */}
                            <div className="mt-3 pt-3 border-t grid grid-cols-3 gap-3 text-center" data-testid={`mobile-core-metrics-${user.id}`}>
                                <div>
                                    <div className="text-lg font-bold text-red-500">{user.dueReviewCount}</div>
                                    <div className="text-xs text-muted-foreground">{t.admin?.dashboard?.masteryNew || "To Review"}</div>
                                </div>
                                <div>
                                    <div className="text-lg font-bold text-orange-600 dark:text-orange-400">+{user.recentErrorCount}</div>
                                    <div className="text-xs text-muted-foreground">{t.admin?.dashboard?.recent7Days || "Last 7 Days"}</div>
                                </div>
                                <div>
                                    <div className="text-lg font-bold">{user.masteryRate}%</div>
                                    <div className="text-xs text-muted-foreground">{t.admin?.dashboard?.masteryRate || "Mastery Rate"}</div>
                                </div>
                            </div>

                            {canSwitchTo(user) && (
                                <div className="mt-3 flex justify-end">
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        disabled={switching}
                                        data-testid={`switch-view-as-mobile-${user.id}`}
                                        onClick={(event) => {
                                            event.stopPropagation();
                                            void switchViewingAs(user.id);
                                        }}
                                    >
                                        <UserRoundCheck className="h-4 w-4 mr-1" />
                                        {switchLabel}
                                    </Button>
                                </div>
                            )}

                            {expandedId === user.id && (
                                <div className="mt-3 pt-3 border-t grid grid-cols-3 gap-3 text-center">
                                    <div>
                                        <div className="text-lg font-bold">{user.notebookCount}</div>
                                        <div className="text-xs text-muted-foreground">{t.admin?.dashboard?.notebooks || "Notebooks"}</div>
                                    </div>
                                    <div>
                                        <div className="text-lg font-bold text-red-500">{user.errorCount}</div>
                                        <div className="text-xs text-muted-foreground">{t.admin?.dashboard?.errors || "Errors"}</div>
                                    </div>
                                    <div>
                                        <div className="text-lg font-bold text-green-500">{user.practiceCount}</div>
                                        <div className="text-xs text-muted-foreground">{t.admin?.dashboard?.practice || "Practice"}</div>
                                    </div>
                                </div>
                            )}
                            {expandedId === user.id && (
                                <div className="mt-3 pt-3 border-t flex justify-between items-center">
                                    <span className="text-xs text-muted-foreground">
                                        {formatDateTime(user.createdAt, 'yyyy-MM-dd', timeZone)}
                                    </span>
                                    <Button
                                        variant="ghost"
                                        size="sm"
                                        onClick={() => onViewDetail(user.id)}
                                    >
                                        <Eye className="h-4 w-4 mr-1" />
                                        {t.admin?.dashboard?.viewDetail || "View Detail"}
                                    </Button>
                                </div>
                            )}
                        </CardContent>
                    </Card>
                ))}
            </div>
        </div>
    )
}
