import type { Metadata } from "next";
import VentureRoom from "./VentureRoom";
import "./venture.css";
export const metadata: Metadata = { title: "Venture Room · Kathavi", robots: { index: false } };
export default function Page() { return <VentureRoom />; }
