import type { Metadata } from "next";
import Respond from "./Respond";
import "./respond.css";
export const metadata: Metadata = { title: "A few questions", robots: { index: false, follow: false } };
export default async function Page({ params }: { params: Promise<{ token: string }> }) { const { token } = await params; return <Respond token={token} />; }
