import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export interface SegmentedOption<T extends string> {
    value: T;
    label: React.ReactNode;
    icon?: LucideIcon;
}

interface SegmentedControlProps<T extends string> {
    options: SegmentedOption<T>[];
    value: T;
    onChange: (value: T) => void;
    className?: string;
}

/** 分段切换控件：等宽排列的选项，选中项浮起高亮；4 项及以上在手机端折为 2×2 */
export function SegmentedControl<T extends string>({ options, value, onChange, className }: SegmentedControlProps<T>) {
    const stacked = options.length >= 4;
    return (
        <div
            className={cn("grid gap-1 rounded-xl bg-muted p-1", stacked && "grid-cols-2 sm:grid-cols-4", className)}
            style={stacked ? undefined : { gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
            role="tablist"
        >
            {options.map(({ value: optionValue, label, icon: Icon }) => {
                const active = optionValue === value;
                return (
                    <button
                        key={optionValue}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        className={cn(
                            "flex items-center justify-center gap-1.5 rounded-lg px-2 py-2.5 text-sm font-medium transition-all",
                            stacked && "flex-col gap-1 px-1 py-2 sm:flex-row sm:gap-1.5 sm:px-2 sm:py-2.5",
                            active ? "bg-card text-primary shadow-sm" : "text-muted-foreground hover:text-foreground"
                        )}
                        onClick={() => onChange(optionValue)}
                    >
                        {Icon && <Icon className="h-4 w-4 shrink-0" />}
                        <span className={cn("truncate", stacked && "w-full text-center text-xs sm:text-sm")}>{label}</span>
                    </button>
                );
            })}
        </div>
    );
}
