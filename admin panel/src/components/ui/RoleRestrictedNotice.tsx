import { Lock } from "lucide-react";

export function RoleRestrictedNotice({
  moduleName,
  requiredNote,
}: {
  moduleName: string;
  requiredNote?: string;
}) {
  return (
    <div className="mx-auto my-8 max-w-lg rounded-xl border border-hairline bg-surface p-6 text-center shadow-xs">
      <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full border border-hairline bg-subtle text-ink-secondary">
        <Lock className="h-5 w-5" />
      </div>
      <h2 className="mt-3 text-base font-semibold text-ink">
        Access Restricted for Current Role
      </h2>
      <p className="mt-1.5 text-xs leading-relaxed text-ink-secondary">
        Your assigned staff role does not include permission to access <strong>{moduleName}</strong>.{" "}
        {requiredNote || "Contact your Super Admin if you require access to this module."}
      </p>
    </div>
  );
}

