import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { CSSProperties } from "react";
import { Mail, MapPin, MessageCircle, Phone } from "lucide-react";
import { requireAdmin } from "@/features/admin/auth/dal";
import { getCustomer } from "@/features/admin/data/customers";
import { CustomerMarketing, CustomerNotes } from "@/features/admin/components/customers/customer-panels";
import { CustomerAvatar, SegmentBadge } from "@/features/admin/components/customers/customers-table";
import { Card, PageHeader, TILE_CLASS, buttonClass } from "@/features/admin/components/ui";
import { formatDate, formatMoney, formatRelative } from "@/features/admin/lib/format";
import { PAYMENT_STATUS_META, type PaymentMethod, type PaymentStatus } from "@/features/admin/lib/order-status";
import { ordersHref } from "@/features/admin/lib/orders-url";
import { cn } from "@/lib/utils";

const PAYMENT_METHODS: PaymentMethod[] = ["UPI", "Card", "COD", "Net banking"];
const PAYMENT_STATUSES: PaymentStatus[] = ["paid", "pending", "refunded"];

function paymentMethodLabel(method: PaymentMethod) {
  return method === "COD" ? "Cash on delivery" : method;
}

export async function generateMetadata({ params }: PageProps<"/admin/customers/[id]">): Promise<Metadata> {
  const customer = getCustomer((await params).id);
  return { title: customer ? customer.name : "Customer not found" };
}

export default async function CustomerPage({ params }: PageProps<"/admin/customers/[id]">) {
  await requireAdmin();
  const now = new Date();
  const customer = getCustomer((await params).id, now);
  if (!customer) notFound();

  const digits = customer.phone.replace(/\D/g, "");
  const stats = [
    { label: "Total spent", value: formatMoney(customer.totalSpentPaise) },
    { label: "Orders", value: String(customer.ordersCount) },
    { label: "Average order", value: formatMoney(customer.avgOrderPaise) },
    { label: "Last order", value: formatRelative(customer.lastOrderAt, now) },
  ];
  const payments = PAYMENT_STATUSES.map((status) => ({
    status,
    label: PAYMENT_STATUS_META[status].label,
    className: PAYMENT_STATUS_META[status].className,
    totalPaise: customer.orders.filter((order) => order.payment.status === status).reduce((total, order) => total + order.totalPaise, 0),
    count: customer.orders.filter((order) => order.payment.status === status).length,
  })).filter((entry) => entry.count > 0);
  const methods = PAYMENT_METHODS.map((method) => {
    const matching = customer.orders.filter((order) => order.payment.method === method);
    return {
      method,
      label: paymentMethodLabel(method),
      count: matching.length,
      totalPaise: matching.reduce((total, order) => total + order.totalPaise, 0),
    };
  }).filter((entry) => entry.count > 0);
  const customerOrdersHref = ordersHref({ q: "", view: "all", payment: "", sort: "newest", page: 1 }, { q: customer.email });
  const profile = [
    { label: "Usual size", value: customer.profile.topSize ?? "—" },
    { label: "Favourite category", value: customer.profile.topCategory ?? "—" },
    { label: "Prefers to pay by", value: customer.profile.preferredPayment === "COD" ? "Cash on delivery" : customer.profile.preferredPayment },
    { label: "Pieces bought", value: String(customer.profile.units) },
  ];

  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-6">
      <PageHeader
        back={{ href: "/admin/customers", label: "Customers" }}
        title={
          <span className="flex items-center gap-3">
            <CustomerAvatar name={customer.name} className="size-10 text-[13px]" />
            {customer.name}
          </span>
        }
        meta={<SegmentBadge segment={customer.segment} />}
        description={`${customer.address.city}, ${customer.address.state} · Customer since ${formatDate(customer.since)}`}
        actions={
          <>
            <a href={`mailto:${customer.email}`} className={buttonClass.secondary}>
              <Mail className="size-4" strokeWidth={1.8} aria-hidden="true" />
              Email
            </a>
            <a href={`https://wa.me/${digits}`} target="_blank" rel="noreferrer" className={buttonClass.secondary}>
              <MessageCircle className="size-4" strokeWidth={1.8} aria-hidden="true" />
              WhatsApp
            </a>
          </>
        }
      />

      <dl className={cn("adm-rise grid grid-cols-2 lg:grid-cols-4", TILE_CLASS)} style={{ "--adm-delay": "60ms" } as CSSProperties}>
        {stats.map((stat, index) => (
          <div
            key={stat.label}
            className={cn("px-5 py-4", index % 2 === 1 ? "border-l border-adm-line" : "", index >= 2 ? "border-t border-adm-line lg:border-t-0" : "", index === 2 ? "lg:border-l" : "")}
          >
            <dt className="text-[12.5px] text-adm-ink-soft">{stat.label}</dt>
            <dd className="mt-1 text-[22px] leading-tight font-semibold tracking-[-0.02em] tabular-nums">{stat.value}</dd>
          </div>
        ))}
      </dl>

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="flex flex-col gap-6 lg:col-span-8">
          <Card
            title="Payment"
            description={`${customer.ordersCount} order${customer.ordersCount === 1 ? "" : "s"} · prefers ${paymentMethodLabel(customer.profile.preferredPayment)}`}
            action={
              <Link href={customerOrdersHref} className={buttonClass.secondary}>
                View all orders
              </Link>
            }
          >
            <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
              {payments.map((entry) => (
                <div key={entry.status}>
                  <dt className={cn("text-[12.5px]", entry.className)}>{entry.label}</dt>
                  <dd className="mt-1 text-[18px] leading-tight font-semibold tracking-[-0.02em] tabular-nums">{formatMoney(entry.totalPaise)}</dd>
                  <dd className="mt-0.5 text-[12px] text-adm-ink-faint">
                    {entry.count} order{entry.count === 1 ? "" : "s"}
                  </dd>
                </div>
              ))}
            </dl>
            <ul className="-mx-5 mt-4 -mb-5 divide-y divide-adm-line border-t border-adm-line">
              {methods.map((entry) => (
                <li key={entry.method} className="flex items-center justify-between gap-4 px-5 py-3 text-[13px]">
                  <span>
                    <span className="font-medium text-adm-ink">{entry.label}</span>
                    <span className="mt-0.5 block text-[12px] text-adm-ink-faint">
                      {entry.count} order{entry.count === 1 ? "" : "s"}
                    </span>
                  </span>
                  <span className="font-medium tabular-nums">{formatMoney(entry.totalPaise)}</span>
                </li>
              ))}
            </ul>
          </Card>

          <Card title="Notes" description="Private to your team">
            <CustomerNotes customerId={customer.id} />
          </Card>
        </div>

        <div className="flex flex-col gap-6 lg:col-span-4">
          <Card title="Contact">
            <ul className="-mt-1 flex flex-col gap-2.5 text-[13px]">
              <li>
                <a href={`mailto:${customer.email}`} className="flex items-center gap-2.5 text-adm-ink-soft hover:text-adm-accent">
                  <Mail className="size-4 text-adm-ink-faint" strokeWidth={1.8} aria-hidden="true" />
                  <span className="truncate">{customer.email}</span>
                </a>
              </li>
              <li>
                <a href={`tel:+${digits}`} className="flex items-center gap-2.5 text-adm-ink-soft tabular-nums hover:text-adm-accent">
                  <Phone className="size-4 text-adm-ink-faint" strokeWidth={1.8} aria-hidden="true" />
                  {customer.phone}
                </a>
              </li>
              <li className="flex gap-2.5 pt-1 text-adm-ink-soft">
                <MapPin className="mt-0.5 size-4 shrink-0 text-adm-ink-faint" strokeWidth={1.8} aria-hidden="true" />
                <address className="leading-relaxed not-italic">
                  {customer.address.line1}
                  <br />
                  {customer.address.city}, {customer.address.state} {customer.address.pincode}
                </address>
              </li>
            </ul>
          </Card>

          <Card title="Shopping profile" description="Worked out from their orders">
            <dl className="-mt-1 grid grid-cols-2 gap-x-4 gap-y-3">
              {profile.map((entry) => (
                <div key={entry.label}>
                  <dt className="text-[12px] text-adm-ink-faint">{entry.label}</dt>
                  <dd className="mt-0.5 text-[13.5px] font-medium">{entry.value}</dd>
                </div>
              ))}
            </dl>
          </Card>

          <Card title="Marketing">
            <CustomerMarketing customerId={customer.id} initial={customer.marketing} />
          </Card>
        </div>
      </div>
    </div>
  );
}
