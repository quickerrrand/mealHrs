import type { ReactNode } from "react";

/** Kitchen applications sit outside /vendor: applicants are signed-in customers without a kitchen yet. */
export default function ApplyLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <main className="vendor-onboarding-main" id="main-content">
      <div className="vendor-onboarding">
        <section className="vendor-onboarding-card stack">{children}</section>
      </div>
    </main>
  );
}
