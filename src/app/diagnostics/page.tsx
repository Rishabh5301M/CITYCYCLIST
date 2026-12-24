import { DiagnosticsView } from '@/components/diagnostics/diagnostics-view';
import { isSupabaseConfigured } from '@/lib/env';

export default function DiagnosticsPage() {
  return <DiagnosticsView supabaseActive={isSupabaseConfigured()} />;
}
