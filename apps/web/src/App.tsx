import { useEffect, useState } from "react";
import {
  ArrowDownToLine,
  ArrowUpRight,
  BookCheck,
  ChevronsUpDown,
  Copy,
  ExternalLink,
  FileLock2,
  LayoutGrid,
  LogOut,
  Send,
  Wallet,
  X,
} from "lucide-react";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import { Separator } from "@/components/ui/separator";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb";
import { addressUrl, useApp } from "@/lib/store";
import { useRoute, type Route } from "@/lib/router";
import { short, tusd } from "@/lib/format";
import { Mark } from "@/components/mark";
import { OverviewPage } from "@/pages/overview";
import { ReceivePage } from "@/pages/receive";
import { PayPage } from "@/pages/pay";
import { DisclosePage } from "@/pages/disclose";
import { VerifyPage } from "@/pages/verify";

export const NAV: { route: Route; label: string; icon: typeof Send }[] = [
  { route: "overview", label: "Overview", icon: LayoutGrid },
  { route: "receive", label: "Payments", icon: ArrowDownToLine },
  { route: "pay", label: "Pay", icon: Send },
  { route: "disclose", label: "Disclose", icon: FileLock2 },
  { route: "verify", label: "Verify", icon: BookCheck },
];

export function App() {
  const route = useRoute();
  useEffect(() => {
    useApp.getState().init();
  }, []);
  const page = NAV.find((n) => n.route === route)!;
  useEffect(() => {
    document.title = `${page.label} | Unseen`;
    window.scrollTo({ top: 0 });
  }, [page]);

  return (
    <SidebarProvider>
      <AppSidebar route={route} />
      {/* min-w-0 lets wide tables scroll inside their card instead of widening the page. */}
      <SidebarInset className="min-w-0">
        <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-2 border-b bg-background/95 px-4 backdrop-blur md:rounded-t-xl">
          <SidebarTrigger className="-ms-1" />
          <Separator orientation="vertical" className="me-1 data-vertical:h-4 data-vertical:self-center" />
          <Breadcrumb>
            <BreadcrumbList>
              <BreadcrumbItem className="hidden sm:inline-flex">
                <BreadcrumbLink href="#/overview">Unseen</BreadcrumbLink>
              </BreadcrumbItem>
              <BreadcrumbSeparator className="hidden sm:inline-flex" />
              <BreadcrumbItem>
                <BreadcrumbPage>{page.label}</BreadcrumbPage>
              </BreadcrumbItem>
            </BreadcrumbList>
          </Breadcrumb>
          <Toolbar />
        </header>
        <ErrorBar />
        <div className="flex w-full min-w-0 flex-1 flex-col bg-page p-4 md:p-6">
          <div className="mx-auto flex w-full max-w-7xl flex-col gap-6">
            {route === "overview" && <OverviewPage />}
            {route === "receive" && <ReceivePage />}
            {route === "pay" && <PayPage />}
            {route === "disclose" && <DisclosePage />}
            {route === "verify" && <VerifyPage />}
          </div>
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}

function AppSidebar({ route }: { route: Route }) {
  const { setOpenMobile } = useSidebar();
  return (
    <Sidebar variant="inset" collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" render={<a href="/" aria-label="Unseen home page" />}>
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-sidebar-accent">
                <Mark className="size-5" />
              </span>
              <span className="grid flex-1 text-start leading-tight group-data-[collapsible=icon]:hidden">
                <span className="truncate font-medium text-foreground">Unseen</span>
                <span className="truncate text-xs text-muted-foreground">Aevum testnet</span>
              </span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <nav aria-label="Main" className="flex min-h-0 flex-1 flex-col">
          <SidebarGroup>
            <SidebarGroupContent>
              <SidebarMenu className="gap-0.5">
                {NAV.map((n) => (
                  <SidebarMenuItem key={n.route}>
                    <SidebarMenuButton
                      isActive={route === n.route}
                      tooltip={n.label}
                      render={<a href={`#/${n.route}`} data-testid={`nav-${n.route}`} onClick={() => setOpenMobile(false)} />}
                    >
                      <n.icon />
                      <span>{n.label}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
          <SidebarGroup className="mt-auto">
            <SidebarGroupContent>
              <SidebarMenu className="gap-0.5">
                <SidebarMenuItem>
                  <SidebarMenuButton size="sm" tooltip="Back to site" render={<a href="/" />}>
                    <ArrowUpRight />
                    <span>Back to site</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
                <SidebarMenuItem>
                  <SidebarMenuButton size="sm" tooltip="Source code" render={<a href="https://github.com/subheeksh5599/unseen" target="_blank" rel="noreferrer" />}>
                    <ExternalLink />
                    <span>Source code</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </nav>
      </SidebarContent>
      <SidebarFooter>
        <NavAccount />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}

function NavAccount() {
  const { account, tusd8, wallet, disconnect } = useApp();
  const { isMobile, state } = useSidebar();
  if (!account) {
    return state === "collapsed" ? null : (
      <SidebarMenu>
        <SidebarMenuItem>
          <ConnectButton block />
        </SidebarMenuItem>
      </SidebarMenu>
    );
  }
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger render={<SidebarMenuButton size="lg" className="data-popup-open:bg-sidebar-accent" />}>
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-sidebar-accent">
              {wallet?.icon ? <img src={wallet.icon} alt="" className="size-5" /> : <Wallet className="size-4" />}
            </span>
            <span className="grid flex-1 text-start text-sm leading-tight">
              <span className="figure truncate">{short(account)}</span>
              <span className="figure truncate text-xs text-muted-foreground">{tusd(tusd8)} tUSD8</span>
            </span>
            <ChevronsUpDown className="ms-auto size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent side={isMobile ? "bottom" : "right"} align="end" className="min-w-56">
            <DropdownMenuGroup>
              <DropdownMenuLabel className="font-normal">
                <div className="text-xs text-muted-foreground">{wallet?.name ?? "Wallet"}</div>
                <div className="figure mt-0.5 truncate text-sm text-foreground">{short(account, 10, 8)}</div>
              </DropdownMenuLabel>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem closeOnClick={false} onClick={() => navigator.clipboard.writeText(account)}>
                <Copy />
                Copy address
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => window.open(addressUrl(account), "_blank")}>
                <ExternalLink />
                View on explorer
              </DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem onClick={disconnect}>
                <LogOut />
                Disconnect
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}

function Toolbar() {
  const { block, relayerUp, account, tusd8 } = useApp();
  return (
    <div className="ms-auto flex items-center gap-3">
      <span className="hidden items-center gap-2 text-sm text-muted-foreground sm:flex" data-testid="block">
        <span className={`size-1.5 rounded-full ${block === null ? "bg-faint" : "bg-mint"}`} aria-hidden />
        <span className="figure">{block === null ? "Reading block" : `Block ${block.toLocaleString("en-US")}`}</span>
      </span>
      {relayerUp === false && <span className="text-sm text-warn">Relayer offline</span>}
      {account ? (
        <>
          <span className="figure hidden text-sm text-muted-foreground md:inline" data-testid="wallet-balance">
            {tusd(tusd8)} tUSD8
          </span>
          <span className="figure rounded-md border px-2.5 py-1 text-sm" data-testid="account">
            {short(account)}
          </span>
        </>
      ) : (
        <ConnectButton />
      )}
    </div>
  );
}

export function ConnectButton({ block = false }: { block?: boolean }) {
  const { wallets, busy, connect } = useApp();
  const [open, setOpen] = useState(false);
  const start = () => {
    if (wallets.length === 1) connect(wallets[0]).catch(() => undefined);
    else setOpen(true);
  };
  return (
    <>
      <Button size="sm" className={block ? "w-full" : undefined} onClick={start} disabled={!!busy} data-testid={block ? "connect-sidebar" : "connect"}>
        <Wallet strokeWidth={1.5} />
        Connect wallet
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Choose a wallet</DialogTitle>
          </DialogHeader>
          {wallets.length === 0 ? (
            <p className="text-sm text-muted-foreground">No browser wallet found. Install MetaMask or Rabby, then reload this page.</p>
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
      <div className="flex items-center gap-3 border-b bg-card px-4 py-2.5 text-sm text-muted-foreground lg:px-6" role="status" data-testid="busy">
        <span className="size-3.5 animate-spin rounded-full border-2 border-muted-foreground/40 border-t-mint" aria-hidden />
        {busy.label}
      </div>
    );
  }
  if (!error) return null;
  return (
    <div className="flex items-start gap-3 border-b bg-refuse-quiet px-4 py-2.5 text-sm text-foreground lg:px-6" role="alert" data-testid="error">
      <span className="min-w-0 flex-1">{error}</span>
      <button className="text-muted-foreground hover:text-foreground" onClick={dismissError} aria-label="Dismiss">
        <X className="size-4" strokeWidth={1.5} />
      </button>
    </div>
  );
}
