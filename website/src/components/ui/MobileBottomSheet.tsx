"use client";

import { useRef, type ReactNode } from "react";
import { motion, useDragControls, type PanInfo } from "motion/react";

interface SheetDragHandleProps {
  onDismiss: () => void;
  className?: string;
}

/**
 * Mobile grab-handle header bar that supports vertical drag-down to dismiss
 * a bottom sheet smoothly (21st.dev / Vaul feel using our existing `motion`).
 */
export function MobileSheetGrabHandle({
  onDismiss,
  className = "",
}: SheetDragHandleProps) {
  const startYRef = useRef<number | null>(null);

  return (
    <div
      role="presentation"
      onTouchStart={(e) => {
        startYRef.current = e.touches[0]?.clientY ?? null;
      }}
      onTouchEnd={(e) => {
        if (startYRef.current === null) return;
        const endY = e.changedTouches[0]?.clientY ?? startYRef.current;
        if (endY - startYRef.current > 65) {
          onDismiss();
        }
        startYRef.current = null;
      }}
      className={`flex w-full cursor-grab items-center justify-center py-2.5 touch-none active:cursor-grabbing ${className}`}
    >
      <span
        aria-hidden="true"
        className="h-1 w-10 rounded-full bg-ink/20"
      />
    </div>
  );
}

interface DraggableBottomSheetBodyProps {
  onDismiss: () => void;
  children: ReactNode;
  className?: string;
}

/**
 * Smooth vertical drag-to-dismiss motion surface for native <dialog> bottom sheets.
 */
export function DraggableBottomSheetBody({
  onDismiss,
  children,
  className = "",
}: DraggableBottomSheetBodyProps) {
  const dragControls = useDragControls();

  const handleDragEnd = (
    _event: MouseEvent | TouchEvent | PointerEvent,
    info: PanInfo,
  ) => {
    if (info.offset.y > 95 || info.velocity.y > 520) {
      onDismiss();
    }
  };

  return (
    <motion.div
      initial={{ y: 36, opacity: 0.92 }}
      animate={{ y: 0, opacity: 1 }}
      transition={{ type: "spring", stiffness: 360, damping: 32, mass: 0.8 }}
      drag="y"
      dragControls={dragControls}
      dragListener={false}
      dragConstraints={{ top: 0, bottom: 0 }}
      dragElastic={{ top: 0, bottom: 0.45 }}
      onDragEnd={handleDragEnd}
      className={`flex flex-col bg-canvas ${className}`}
    >
      <div
        onPointerDown={(e) => dragControls.start(e)}
        className="flex w-full shrink-0 cursor-grab items-center justify-center bg-surface pt-2.5 pb-1 touch-none active:cursor-grabbing md:hidden"
      >
        <span aria-hidden="true" className="h-1 w-10 rounded-full bg-ink/20" />
      </div>
      {children}
    </motion.div>
  );
}

