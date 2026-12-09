import { useEffect, useState } from "react";
import { ArrowDownToLine, ArrowUpRight, BookCheck, FileLock2, LogOut, Send, Wallet, X } from "lucide-react";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useApp } from "@/lib/store";
import { useRoute, type Route } from "@/lib/router";
import { short, tusd } from "@/lib/format";
import { Mark } from "@/components/mark";
import { ReceivePage } from "@/pages/receive";
import { PayPage } from "@/pages/pay";
import { DisclosePage } from "@/pages/disclose";
import { VerifyPage } from "@/pages/verify";

const NAV: { route: Route; label: string; icon: typeof Send }[] = [
  { route: "receive", label: "Receive", icon: ArrowDownToLine },
  { route: "pay", label: "Pay", icon: Send },
  { route: "disclose", label: "Disclose", icon: FileLock2 },
  { route: "verify", label: "Verify", icon: BookCheck },
];

export function App() {
  const route = useRoute();
  useEffect(() => {
    useApp.getState().init();
  }, []);
  useEffect(() => {
    document.title = `${NAV.find((n) => n.route === route)?.label} | Unseen`;
  }, [route]);

  return (
    <SidebarProvider>
      <Sidebar collapsible="offcanvas">
        <SidebarHeader className="px-3 pt-4 pb-2">
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton size="lg" render={<a href="/" aria-label="Unseen home page" />}>
                <Mark className="size-7 shrink-0" />
                <span className="text-base font-medium text-foreground">Unseen</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarHeader>
        <SidebarContent className="px-3 pt-4">
          <SidebarMenu className="gap-1">
            {NAV.map((n) => (
              <SidebarMenuItem key={n.route}>
                <SidebarMenuButton
                  isActive={route === n.route}
                  className="h-9 gap-2.5 data-active:bg-sidebar-accent data-active:text-foreground data-active:shadow-[inset_0_0_0_1px_var(--sidebar-border)]"
                  render={<a href={`#/${n.route}`} data-testid={`nav-${n.route}`} />}
                >
                  <n.icon className="size-4" strokeWidth={1.5} />
                  <span>{n.label}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </SidebarContent>
        <SidebarFooter className="px-3 pb-4">
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton className="h-9 gap-2.5" render={<a href="/" />}>
                <ArrowUpRight className="size-4" strokeWidth={1.5} />
                <span>Back to site</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarFooter>
      </Sidebar>
      <SidebarInset className="min-w-0 bg-background">
        <Header />
        <ErrorBar />
        <div className="mx-auto w-full max-w-[1280px] px-6 pt-8 pb-16 lg:px-8">
          {route === "receive" && <ReceivePage />}
          {route === "pay" && <PayPage />}
          {route === "disclose" && <DisclosePage />}
          {route === "verify" && <VerifyPage />}
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}

function Header() {
  const { block, account, tusd8, relayerUp } = useApp();
  return (
    <header className="sticky top-0 z-10 flex h-14 items-center gap-4 border-b bg-background/95 px-4 backdrop-blur lg:px-8">
      <SidebarTrigger className="md:hidden" aria-label="Open menu" />
      <div className="flex min-w-0 items-center gap-4 text-sm text-muted-foreground">
        <span>Aevum testnet</span>
        <span className="figure hidden text-faint sm:inline" data-testid="block">
          {block === null ? "Reading block" : `Block ${block.toLocaleString("en-US")}`}
        </span>
        {relayerUp === false && <span className="text-warn">Relayer offline</span>}
      </div>
      <div className="ml-auto flex items-center gap-3">
        {account && (
          <span className="figure hidden text-sm text-muted-foreground md:inline" data-testid="wallet-balance">
            {tusd(tusd8)} tUSD8
          </span>
        )}
        <ConnectButton />
      </div>
    </header>
  );
}

function ConnectButton() {
  const { wallets, account, busy, connect, disconnect } = useApp();
  const [open, setOpen] = useState(false);
  if (account) {
    return (
      <div className="flex items-center gap-1">
        <span className="figure rounded-md border px-2.5 py-1 text-sm" data-testid="account">
          {short(account)}
        </span>
        <Button variant="ghost" size="icon-sm" aria-label="Disconnect" onClick={disconnect}>
          <LogOut className="size-4" strokeWidth={1.5} />
        </Button>
      </div>
    );
  }
  const start = () => {
    if (wallets.length === 1) connect(wallets[0]).catch(() => undefined);
    else setOpen(true);
  };
  return (
    <>
      <Button size="sm" onClick={start} disabled={!!busy} data-testid="connect">
        <Wallet className="size-4" strokeWidth={1.5} />
        Connect wallet
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Choose a wallet</DialogTitle>
          </DialogHeader>
          {wallets.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No browser wallet found. Install MetaMask or Rabby, then reload this page.
            </p>
          ) : (
            <div className="grid gap-2">
              {wallets.map((w) => (
                <Button
                  key={w.id}
                  variant="outline"
                  className="h-11 justify-start gap-3"
                  onClick={() => {
                    setOpen(false);
                    connect(w).catch(() => undefined);
                  }}
                >
                  {w.icon && <img src={w.icon} alt="" className="size-5" />}
                  {w.name}
                </Button>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

function ErrorBar() {
  const { error, busy, dismissError } = useApp();
  if (busy) {
    return (
      <div className="border-b bg-card px-4 py-2.5 text-sm text-muted-foreground lg:px-8" role="status" data-testid="busy">
        {busy.label}
      </div>
    );
  }
  if (!error) return null;
  return (
    <div className="flex items-start gap-3 border-b bg-refuse-quiet px-4 py-2.5 text-sm text-foreground lg:px-8" role="alert" data-testid="error">
      <span className="min-w-0 flex-1">{error}</span>
      <button className="text-muted-foreground hover:text-foreground" onClick={dismissError} aria-label="Dismiss">
        <X className="size-4" strokeWidth={1.5} />
      </button>
    </div>
  );
}
