import {
  LayoutDashboard,
  Inbox,
  CalendarClock,
  CalendarDays,
  Sparkles,
  BarChart3,
  FileBarChart,
  Users,
  FolderKanban,
  Database,
  Shield,
  Droplets,
  Upload,
  ShieldCheck,
  Target,
  LogOut,
  Building2,
  UserCog,
  CreditCard,
  Bell,
  Lock,
  Compass,
  GraduationCap,
  FileArchive,
  HelpCircle,
  UserCircle,
  ClipboardList,
  BookOpen,
} from "lucide-react";
import { useLocation, Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarHeader,
  SidebarFooter,
  useSidebar,
} from "@/components/ui/sidebar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/theme-toggle";
import { useAuth } from "@/hooks/use-auth";
import { useAppConfig } from "@/hooks/use-app-config";

const dataItems = [
  { title: "Reports", url: "/reports", icon: FileBarChart },
  { title: "Emission Factors", url: "/emission-factors", icon: Database },
  { title: "Import Data", url: "/import", icon: Upload },
  { title: "Data check", url: "/data-validation", icon: ShieldCheck },
  { title: "Reduction Targets", url: "/reduction-targets", icon: Target },
];

// Consultants (power users) keep the full learning + tooling list.
const learnItems = [
  { title: "Guides", url: "/guides", icon: BookOpen },
  { title: "Data Collection Planner", url: "/data-planner", icon: ClipboardList },
  { title: "Guided Setup", url: "/guided", icon: Compass },
  { title: "Training Center", url: "/training", icon: GraduationCap },
  { title: "Raw Data Appendix", url: "/appendix", icon: FileArchive },
  { title: "Help & FAQ", url: "/help", icon: HelpCircle },
];

// Business users get a short help list; everything else reaches them through Guides.
const businessHelpItems = [
  { title: "Training Center", url: "/training", icon: GraduationCap },
  { title: "Help & FAQ", url: "/help", icon: HelpCircle },
];

const settingsItems = [
  { title: "Account", url: "/settings/account", icon: UserCircle },
  { title: "Organization", url: "/settings/organization", icon: Building2 },
  { title: "Team", url: "/settings/team", icon: UserCog },
  { title: "Billing", url: "/settings/billing", icon: CreditCard },
  { title: "Notifications", url: "/settings/notifications", icon: Bell },
  { title: "Privacy", url: "/settings/privacy", icon: Lock },
  { title: "Privacy Policy", url: "/privacy", icon: Shield },
];

export function AppSidebar() {
  const [location] = useLocation();
  const { user, logout } = useAuth();
  const { config } = useAppConfig();
  const { isMobile, setOpenMobile } = useSidebar();
  const isBusiness = user?.userType === "business";
  const roleLabel = user?.role === "admin" ? "Admin" : user?.role === "editor" ? "Editor" : "Viewer";

  const isActive = (url: string) =>
    location === url || (url !== "/" && location.startsWith(url));

  // Business users get a slim help list (Guides lives in the workspace group and
  // launches the power tools); consultants keep the full learning + tooling menu.
  const helpItems = isBusiness ? businessHelpItems : learnItems;
  const helpLabel = isBusiness ? "Help" : "Help & Learning";

  const handleNavClick = () => {
    if (isMobile) setOpenMobile(false);
  };

  // Inbox badge: urgent items when there are any, otherwise everything open.
  const { data: inbox } = useQuery<{ counts: { high: number; total: number } }>({ queryKey: ["/api/inbox"], refetchInterval: 5 * 60_000, staleTime: 60_000, refetchOnWindowFocus: true, enabled: !!user });

  const mainItems = isBusiness
    ? [
        { title: "Dashboard", url: "/", icon: LayoutDashboard },
        { title: "Guides", url: "/guides", icon: BookOpen },
        { title: "Projects", url: "/projects", icon: FolderKanban },
        { title: "Reports", url: "/reports", icon: FileBarChart },
        {
          title: "My Company",
          url: user?.companyClientId ? `/clients/${user.companyClientId}` : "/clients",
          icon: Building2,
        },
        { title: "Inbox", url: "/inbox", icon: Inbox },
        { title: "Calendar", url: "/calendar", icon: CalendarDays },
        { title: "Compliance", url: "/compliance", icon: CalendarClock },
        { title: "Why Headwaters", url: "/why", icon: Sparkles },
      ]
    : [
        { title: "Dashboard", url: "/", icon: LayoutDashboard },
        { title: "Inbox", url: "/inbox", icon: Inbox },
        { title: "Calendar", url: "/calendar", icon: CalendarDays },
        { title: "Compliance", url: "/compliance", icon: CalendarClock },
        { title: "Why Headwaters", url: "/why", icon: Sparkles },
        { title: "Clients", url: "/clients", icon: Users },
        { title: "Projects", url: "/projects", icon: FolderKanban },
        { title: "Portfolio", url: "/portfolio", icon: BarChart3 },
      ];

  return (
    <Sidebar>
      <SidebarHeader className="px-4 py-5">
        <Link href="/" onClick={handleNavClick}>
          <div className="flex items-center gap-3 cursor-pointer" data-testid="link-home-logo">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary">
              <Droplets className="h-5 w-5 text-primary-foreground" />
            </div>
            <div className="flex flex-col">
              <span className="text-sm font-bold tracking-tight leading-none">Headwaters</span>
              <span className="text-[11px] text-muted-foreground leading-none mt-1">
                {isBusiness ? user?.companyName || "Carbon Accounting" : "Carbon Accounting"}
              </span>
            </div>
          </div>
        </Link>
      </SidebarHeader>

      <SidebarContent className="px-2">
        <SidebarGroup>
          <SidebarGroupLabel className="text-[10px] uppercase tracking-widest font-semibold text-muted-foreground/70 px-3 mb-1">
            {isBusiness ? "My Workspace" : "Overview"}
          </SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {mainItems.map((item) => (
                <SidebarMenuItem key={item.title}>
                  <SidebarMenuButton
                    asChild
                    data-active={isActive(item.url)}
                    className="data-[active=true]:bg-sidebar-accent data-[active=true]:font-medium rounded-lg h-11 transition-colors"
                  >
                    <Link
                      href={item.url}
                      onClick={handleNavClick}
                      data-testid={`link-nav-${item.title.toLowerCase().replace(/\s/g, "-")}`}
                    >
                      <item.icon className="h-4 w-4 shrink-0" />
                      <span className="text-[13px]">{config.betaMode && item.title === "Billing" ? "Beta access" : item.title}</span>
                      {item.url === "/inbox" && (inbox?.counts.total ?? 0) > 0 && (
                        <Badge variant={inbox!.counts.high ? "destructive" : "secondary"} className="ml-auto h-5 min-w-5 justify-center px-1.5 text-[10px]" data-testid="badge-inbox-count">
                          {inbox!.counts.high || inbox!.counts.total}
                        </Badge>
                      )}
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        {!isBusiness && (
          <SidebarGroup>
            <SidebarGroupLabel className="text-[10px] uppercase tracking-widest font-semibold text-muted-foreground/70 px-3 mb-1">
              Data & Reports
            </SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {dataItems.map((item) => (
                  <SidebarMenuItem key={item.title}>
                    <SidebarMenuButton
                      asChild
                      data-active={isActive(item.url)}
                      className="data-[active=true]:bg-sidebar-accent data-[active=true]:font-medium rounded-lg h-11 transition-colors"
                    >
                      <Link
                        href={item.url}
                        onClick={handleNavClick}
                        data-testid={`link-nav-${item.title.toLowerCase().replace(/\s/g, "-")}`}
                      >
                        <item.icon className="h-4 w-4 shrink-0" />
                        <span className="text-[13px]">{item.title}</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        )}

        <SidebarGroup>
          <SidebarGroupLabel className="text-[10px] uppercase tracking-widest font-semibold text-muted-foreground/70 px-3 mb-1">
            {helpLabel}
          </SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {helpItems.map((item) => (
                <SidebarMenuItem key={item.title}>
                  <SidebarMenuButton
                    asChild
                    data-active={isActive(item.url)}
                    className="data-[active=true]:bg-sidebar-accent data-[active=true]:font-medium rounded-lg h-11 transition-colors"
                  >
                    <Link
                      href={item.url}
                      onClick={handleNavClick}
                      data-testid={`link-nav-${item.title.toLowerCase().replace(/[\s&]/g, "-")}`}
                    >
                      <item.icon className="h-4 w-4 shrink-0" />
                      <span className="text-[13px]">{item.title}</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        <SidebarGroup>
          <SidebarGroupLabel className="text-[10px] uppercase tracking-widest font-semibold text-muted-foreground/70 px-3 mb-1">
            Settings
          </SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {settingsItems.map((item) => (
                <SidebarMenuItem key={item.title}>
                  <SidebarMenuButton
                    asChild
                    data-active={isActive(item.url)}
                    className="data-[active=true]:bg-sidebar-accent data-[active=true]:font-medium rounded-lg h-11 transition-colors"
                  >
                    <Link
                      href={item.url}
                      onClick={handleNavClick}
                      data-testid={`link-nav-${item.title.toLowerCase().replace(/\s/g, "-")}`}
                    >
                      <item.icon className="h-4 w-4 shrink-0" />
                      <span className="text-[13px]">{item.title}</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter className="px-4 py-4 border-t">
        {user && (
          <div className="flex items-center justify-between mb-3">
            <div className="flex flex-col min-w-0">
              <span className="text-[12px] font-medium truncate">{user.username}</span>
              <span className="text-[10px] text-muted-foreground capitalize">
                {roleLabel} · {isBusiness ? "Business" : "Consultant"}
              </span>
            </div>
            <Button
              variant="ghost"
              size="icon"
              className="h-11 w-11 shrink-0"
              onClick={() => logout()}
              data-testid="button-logout"
              title="Sign out"
            >
              <LogOut className="h-3.5 w-3.5" />
            </Button>
          </div>
        )}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 flex-wrap">
            <Badge variant="outline" className="text-[10px] font-medium px-2 py-0.5 rounded-md" data-testid="badge-compliance-ghg">
              GHG Protocol
            </Badge>
            <Badge variant="outline" className="text-[10px] font-medium px-2 py-0.5 rounded-md" data-testid="badge-compliance-iso">
              ISO 14064
            </Badge>
          </div>
          <ThemeToggle />
        </div>
      </SidebarFooter>
    </Sidebar>
  );
}
