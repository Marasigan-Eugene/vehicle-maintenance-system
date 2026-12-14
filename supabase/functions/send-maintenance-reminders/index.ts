// Deploy as a Supabase Edge Function. Configure secrets:
// SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, RESEND_API_KEY, REMINDER_FROM_EMAIL
// Invoke daily using Supabase Cron/pg_cron + pg_net or an external scheduler.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  const authHeader = req.headers.get('authorization') || '';
  const expected = `Bearer ${Deno.env.get('REMINDER_FUNCTION_SECRET') || ''}`;
  if (!Deno.env.get('REMINDER_FUNCTION_SECRET') || authHeader !== expected) {
    return new Response('Unauthorized', { status: 401 });
  }
  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const resendKey = Deno.env.get('RESEND_API_KEY');
  const from = Deno.env.get('REMINDER_FROM_EMAIL');
  if (!resendKey || !from) return Response.json({ error: 'Email provider secrets are not configured.' }, { status: 500 });

  const today = new Date(); today.setUTCHours(0,0,0,0);
  const cutoff = new Date(today); cutoff.setUTCDate(cutoff.getUTCDate()+30);
  const iso = (d: Date) => d.toISOString().slice(0,10);
  const { data: dueVehicles, error } = await supabase.from('vehicles').select('id,vehicle_name,plate_number,brand,model,next_pms_date,status').not('next_pms_date','is',null).lte('next_pms_date',iso(cutoff));
  if (error) return Response.json({ error: error.message }, { status: 500 });

  const { data: recipients, error: recipientError } = await supabase.from('profiles').select('id,full_name').in('role',['admin','employee']);
  if (recipientError) return Response.json({ error: recipientError.message }, { status: 500 });
  const { data: authUsers } = await supabase.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const emails = (authUsers?.users || []).filter(u => recipients?.some(p => p.id === u.id) && u.email).map(u => u.email!);

  let created = 0, mailed = 0;
  for (const v of dueVehicles || []) {
    const due = new Date(`${v.next_pms_date}T00:00:00Z`);
    const days = Math.ceil((due.getTime()-today.getTime())/86400000);
    const title = `${v.vehicle_name} — ${days < 0 ? `PMS overdue by ${Math.abs(days)} day(s)` : days === 0 ? 'PMS due today' : `PMS due in ${days} day(s)`}`;
    const body = `${v.brand} ${v.model} (${v.plate_number}) is scheduled for maintenance on ${v.next_pms_date}. Current vehicle status: ${v.status}.`;
    const { data: inserted, error: insertError } = await supabase.from('notifications').upsert({ vehicle_id:v.id, due_date:v.next_pms_date, notification_type:'pms', title, body }, { onConflict:'vehicle_id,due_date,notification_type', ignoreDuplicates:true }).select('id');
    if (insertError) continue;
    created += inserted?.length || 0;
    if (emails.length && inserted?.length) {
      const response = await fetch('https://api.resend.com/emails', { method:'POST', headers:{'Authorization':`Bearer ${resendKey}`,'Content-Type':'application/json'}, body:JSON.stringify({from,to:emails,subject:`VMMS maintenance reminder: ${v.vehicle_name}`,html:`<h2>${title}</h2><p>${body}</p><p>Please review the Vehicle Maintenance Management System and arrange the required service.</p>`}) });
      if (response.ok) { mailed++; await supabase.from('notifications').update({email_sent_at:new Date().toISOString()}).eq('vehicle_id',v.id).eq('due_date',v.next_pms_date).eq('notification_type','pms'); }
    }
  }
  return Response.json({ checked:dueVehicles?.length || 0, notificationsCreated:created, emailsSent:mailed });
});
