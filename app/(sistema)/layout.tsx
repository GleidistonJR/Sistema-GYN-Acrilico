import Header from "@/app/(sistema)/components/Header";

export default function SistemaLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="sistema-layout">
      <Header />
      <main className="sistema-conteudo min-h-[calc(100dvh-4rem)]">
        {children}
      </main>
      {/* <Footer /> se você tiver um */}
    </div>
  );
}
