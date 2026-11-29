import type { Metadata } from "next";
import { Demo } from "@/components/demo";

export const metadata: Metadata = {
  title: "Sala demo · Call dos Games",
  description: "Veja o Call dos Games por dentro, sem criar conta. Nada é salvo.",
};

export default function DemoPage() {
  return <Demo />;
}
