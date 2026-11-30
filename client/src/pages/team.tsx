import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useToast } from "@/hooks/use-toast";
import { Users, UserPlus, Mail, Copy, Trash2, Crown, Edit, Eye, Shield } from "lucide-react";

type Member = {
  id: string;
  username: string;
  role: string;
  userType: string;
};

type Invitation = {
  id: string;
  email: string;
  role: string;
  expiresAt: string;
};

type InviteResult = {
  id: string;
  email: string;
  role: string;
  token: string;
  inviteUrl: string;
  orgName: string;
  expiresAt: string;
  emailSent: boolean;
};

type Organization = {
  id: string;
  name: string;
};

const roleConfig = {
  admin: { label: "Admin", icon: Crown, color: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400" },
  editor: { label: "Editor", icon: Edit, color: "bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-400" },
  viewer: { label: "Viewer", icon: Eye, color: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300" },
};

function RoleBadge({ role }: { role: string }) {
  const cfg = roleConfig[role as keyof typeof roleConfig] || roleConfig.viewer;
  const Icon = cfg.icon;
  return (
    <span className={`inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full ${cfg.color}`} data-testid={`badge-role-${role}`}>
      <Icon className="h-3 w-3" />
      {cfg.label}
    </span>
  );
}

function RoleSelector({
  member,
  isLastAdmin,
  onChange,
}: {
  member: Member;
  isLastAdmin: boolean;
  onChange: (role: string) => void;
}) {
  const selector = (
    <Select value={member.role} disabled={isLastAdmin} onValueChange={onChange}>
      <SelectTrigger className="w-28 h-7 text-xs" data-testid={`select-role-${member.id}`}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="admin">Admin</SelectItem>
        <SelectItem value="editor">Editor</SelectItem>
        <SelectItem value="viewer">Viewer</SelectItem>
      </SelectContent>
    </Select>
  );

  if (!isLastAdmin) return selector;

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span tabIndex={0} data-testid={`tooltip-last-admin-${member.id}`}>
          {selector}
        </span>
      </TooltipTrigger>
      <TooltipContent>
        <p className="text-xs max-w-xs">
          This is the only admin. Promote another member to admin before changing this role.
        </p>
      </TooltipContent>
    </Tooltip>
  );
}

export default function TeamPage() {
  const { user, isAdmin } = useAuth();
  const { toast } = useToast();
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState("editor");
  const [inviteDialogOpen, setInviteDialogOpen] = useState(false);
  const [inviteResult, setInviteResult] = useState<InviteResult | null>(null);

  const { data: org } = useQuery<Organization>({
    queryKey: ["/api/team/org"],
    enabled: !!user,
  });

  const { data: members = [], isLoading: membersLoading } = useQuery<Member[]>({
    queryKey: ["/api/team/members"],
    enabled: !!user,
  });

  const { data: invitations = [] } = useQuery<Invitation[]>({
    queryKey: ["/api/team/invitations"],
    enabled: isAdmin,
  });

  const adminCount = members.filter((m) => m.role === "admin").length;

  const inviteMutation = useMutation({
    mutationFn: async (data: { email: string; role: string }) => {
      const res = await apiRequest("POST", "/api/team/invite", data);
      return res.json() as Promise<InviteResult>;
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/team/invitations"] });
      queryClient.invalidateQueries({ queryKey: ["/api/billing/subscription"] });
      setInviteResult(data);
      setInviteEmail("");
    },
    onError: (err: Error) => {
      toast({ title: "Failed to create invitation", description: err.message, variant: "destructive" });
    },
  });

  const changeRoleMutation = useMutation({
    mutationFn: async ({ userId, role }: { userId: string; role: string }) => {
      const res = await apiRequest("PATCH", `/api/team/members/${userId}`, { role });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/team/members"] });
      toast({ title: "Role updated successfully" });
    },
    onError: (err: Error) => {
      // Error format from apiRequest: "<status>: <body-text>"
      const raw = err.message.replace(/^\d+:\s*/, "");
      let description = raw;
      try {
        const parsed = JSON.parse(raw);
        if (parsed?.message) description = parsed.message;
      } catch {
        // not JSON, use raw text
      }
      const isLastAdminError = /at least one admin/i.test(description);
      toast({
        title: isLastAdminError ? "Can't change role" : "Failed to update role",
        description,
        variant: "destructive",
      });
    },
  });

  const removeMemberMutation = useMutation({
    mutationFn: async (userId: string) => {
      await apiRequest("DELETE", `/api/team/members/${userId}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/team/members"] });
      queryClient.invalidateQueries({ queryKey: ["/api/billing/subscription"] });
      toast({ title: "Member removed" });
    },
    onError: (err: Error) => {
      toast({ title: "Failed to remove member", description: err.message, variant: "destructive" });
    },
  });

  const cancelInviteMutation = useMutation({
    mutationFn: async (inviteId: string) => {
      await apiRequest("DELETE", `/api/team/invitations/${inviteId}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/team/invitations"] });
      toast({ title: "Invitation cancelled" });
    },
  });

  const handleInvite = async () => {
    if (!inviteEmail.trim()) return;
    await inviteMutation.mutateAsync({ email: inviteEmail, role: inviteRole });
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    toast({ title: "Copied to clipboard" });
  };

  return (
    <div className="container mx-auto p-6 max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight" data-testid="heading-team">Team Management</h1>
        {org && (
          <p className="text-muted-foreground text-sm mt-1">
            Organization: <span className="font-medium text-foreground">{org.name}</span>
          </p>
        )}
      </div>

      {/* Role legend */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base flex items-center gap-2">
            <Shield className="h-4 w-4" /> Role Permissions
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-3 gap-3 text-sm">
            <div className="space-y-1">
              <RoleBadge role="admin" />
              <p className="text-xs text-muted-foreground">Full access including team management, delete clients & projects</p>
            </div>
            <div className="space-y-1">
              <RoleBadge role="editor" />
              <p className="text-xs text-muted-foreground">Create and edit all data, add emission entries and targets</p>
            </div>
            <div className="space-y-1">
              <RoleBadge role="viewer" />
              <p className="text-xs text-muted-foreground">Read-only access, can view reports and data</p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Members */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle className="text-base flex items-center gap-2">
              <Users className="h-4 w-4" /> Members ({members.length})
            </CardTitle>
            <CardDescription>People with access to your organization's data</CardDescription>
          </div>
          {isAdmin && (
            <Dialog open={inviteDialogOpen} onOpenChange={(o) => { setInviteDialogOpen(o); if (!o) setInviteResult(null); }}>
              <DialogTrigger asChild>
                <Button size="sm" data-testid="button-invite-member">
                  <UserPlus className="h-4 w-4 mr-1.5" /> Invite Member
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Invite a Team Member</DialogTitle>
                  <DialogDescription>
                    Generate an invite link to share with your new team member.
                    {org && ` They will join ${org.name}.`}
                  </DialogDescription>
                </DialogHeader>
                {!inviteResult ? (
                  <div className="space-y-4">
                    <div className="space-y-1.5">
                      <Label htmlFor="invite-email">Email address</Label>
                      <Input
                        id="invite-email"
                        data-testid="input-invite-email"
                        type="email"
                        placeholder="colleague@company.com"
                        value={inviteEmail}
                        onChange={(e) => setInviteEmail(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="invite-role">Role</Label>
                      <Select value={inviteRole} onValueChange={setInviteRole}>
                        <SelectTrigger id="invite-role" data-testid="select-invite-role">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="admin">Admin — full access</SelectItem>
                          <SelectItem value="editor">Editor — create & edit</SelectItem>
                          <SelectItem value="viewer">Viewer — read only</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <DialogFooter>
                      <Button
                        onClick={handleInvite}
                        disabled={inviteMutation.isPending || !inviteEmail.trim()}
                        data-testid="button-send-invite"
                      >
                        {inviteMutation.isPending ? "Sending…" : "Send Invitation"}
                      </Button>
                    </DialogFooter>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {inviteResult.emailSent ? (
                      <div className="p-3 bg-green-50 dark:bg-green-950/30 border border-green-200 dark:border-green-800 rounded-lg">
                        <p className="text-sm font-medium text-green-800 dark:text-green-400" data-testid="text-invite-sent">
                          Invitation sent to {inviteResult.email}
                        </p>
                        <p className="text-xs text-green-700 dark:text-green-500 mt-0.5">
                          They'll receive an email with a link to join {inviteResult.orgName}.
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <p className="text-sm text-muted-foreground" data-testid="text-invite-link-fallback">
                          Email delivery is not configured. Share this link directly with {inviteResult.email}:
                        </p>
                        <div className="p-3 bg-muted rounded-lg">
                          <div className="flex items-center gap-2">
                            <code className="text-xs flex-1 break-all">{inviteResult.inviteUrl}</code>
                            <Button
                              variant="outline"
                              size="icon"
                              className="shrink-0 h-7 w-7"
                              onClick={() => copyToClipboard(inviteResult.inviteUrl)}
                              data-testid="button-copy-invite-url"
                            >
                              <Copy className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </div>
                      </div>
                    )}
                    <p className="text-xs text-muted-foreground">
                      This invitation expires in 7 days. The invitee will create their account and automatically join your organization.
                    </p>
                    <DialogFooter>
                      <Button variant="outline" onClick={() => { setInviteResult(null); setInviteEmail(""); }}>
                        Invite Another
                      </Button>
                      <Button onClick={() => { setInviteDialogOpen(false); setInviteResult(null); }}>
                        Done
                      </Button>
                    </DialogFooter>
                  </div>
                )}
              </DialogContent>
            </Dialog>
          )}
        </CardHeader>
        <CardContent>
          {membersLoading ? (
            <div className="space-y-2">
              {[1, 2].map(i => (
                <div key={i} className="h-12 rounded-lg bg-muted animate-pulse" />
              ))}
            </div>
          ) : (
            <div className="space-y-2">
              {members.map((member) => (
                <div
                  key={member.id}
                  className="flex items-center justify-between p-3 rounded-lg border bg-card"
                  data-testid={`row-member-${member.id}`}
                >
                  <div className="flex items-center gap-3">
                    <div className="h-8 w-8 rounded-full bg-muted flex items-center justify-center text-sm font-medium">
                      {member.username[0].toUpperCase()}
                    </div>
                    <div>
                      <span className="text-sm font-medium">{member.username}</span>
                      {member.id === user?.id && (
                        <span className="text-xs text-muted-foreground ml-1.5">(you)</span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    {isAdmin && member.id !== user?.id ? (
                      <RoleSelector
                        member={member}
                        isLastAdmin={member.role === "admin" && adminCount <= 1}
                        onChange={(role) => changeRoleMutation.mutate({ userId: member.id, role })}
                      />
                    ) : (
                      <RoleBadge role={member.role} />
                    )}
                    {isAdmin && member.id !== user?.id && (
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-destructive" data-testid={`button-remove-member-${member.id}`}>
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>Remove {member.username}?</AlertDialogTitle>
                            <AlertDialogDescription>
                              They will lose access to all organization data immediately.
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel>Cancel</AlertDialogCancel>
                            <AlertDialogAction
                              onClick={() => removeMemberMutation.mutate(member.id)}
                              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                            >
                              Remove
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Pending Invitations */}
      {isAdmin && invitations.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <Mail className="h-4 w-4" /> Pending Invitations ({invitations.length})
            </CardTitle>
            <CardDescription>These invitations have not been accepted yet</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              {invitations.map((inv) => (
                <div
                  key={inv.id}
                  className="flex items-center justify-between p-3 rounded-lg border bg-card"
                  data-testid={`row-invitation-${inv.id}`}
                >
                  <div>
                    <span className="text-sm">{inv.email}</span>
                    <p className="text-xs text-muted-foreground">
                      Expires {new Date(inv.expiresAt).toLocaleDateString()}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <RoleBadge role={inv.role} />
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 text-muted-foreground hover:text-destructive"
                      onClick={() => cancelInviteMutation.mutate(inv.id)}
                      data-testid={`button-cancel-invite-${inv.id}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
