import { useState, useEffect } from 'react';
import { notificationsApi } from '../api/studentApi';
import { Card, CardContent } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Bell, CheckCheck, Loader2 } from 'lucide-react';

const NotificationsPage = ({ addToast }) => {
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);

  const loadNotifications = async () => {
    setLoading(true);
    try {
      const res = await notificationsApi.getAll();
      setNotifications(res.data.notifications || []);
      setUnreadCount(res.data.unreadCount || 0);
    } catch {
      addToast?.('Failed to load notifications', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadNotifications();
  }, []);

  const handleMarkRead = async (id) => {
    try {
      await notificationsApi.markRead(id);
      setNotifications((prev) => prev.map((n) => (n._id === id ? { ...n, isRead: true } : n)));
      setUnreadCount((c) => Math.max(0, c - 1));
    } catch {
      // ignore
    }
  };

  const handleMarkAll = async () => {
    try {
      await notificationsApi.markAllRead();
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
      setUnreadCount(0);
    } catch {
      addToast?.('Unable to update notifications', 'error');
    }
  };

  return (
    <div className="space-y-5 max-w-4xl mx-auto pb-10">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
        <div>
          <h2 className="text-3xl font-display font-bold flex items-center gap-2.5">
            <Bell className="h-7 w-7 text-primary" /> Notifications
          </h2>
          <p className="text-sm text-muted-foreground">
            Updates on fee invoices, payments, receipts, and school notices ({unreadCount} unread).
          </p>
        </div>
        {unreadCount > 0 && (
          <Button variant="outline" size="sm" onClick={handleMarkAll}>
            <CheckCheck className="h-4 w-4 mr-1.5" /> Mark All Read
          </Button>
        )}
      </div>

      <Card className="glass-card border-border/60">
        <CardContent className="p-0">
          {loading ? (
            <div className="flex items-center justify-center h-48 gap-2 text-muted-foreground">
              <Loader2 className="h-5 w-5 animate-spin text-primary" /> Loading alerts...
            </div>
          ) : notifications.length === 0 ? (
            <div className="p-12 text-center text-sm text-muted-foreground">
              No notifications recorded yet.
            </div>
          ) : (
            <div className="divide-y divide-border/50">
              {notifications.map((n) => (
                <div
                  key={n._id}
                  onClick={() => !n.isRead && handleMarkRead(n._id)}
                  className={`p-4 flex items-start justify-between gap-4 cursor-pointer transition-colors ${
                    n.isRead ? 'opacity-75 hover:bg-muted/20' : 'bg-primary/5 hover:bg-primary/10'
                  }`}
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      {!n.isRead && <span className="h-2 w-2 rounded-full bg-primary" />}
                      <span className="font-semibold text-sm">{n.title}</span>
                    </div>
                    <p className="text-xs text-muted-foreground leading-relaxed">{n.message}</p>
                    <p className="text-[11px] text-muted-foreground/70">
                      {new Date(n.createdAt).toLocaleString('en-IN')}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
};

export default NotificationsPage;
