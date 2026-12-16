import { 
  ResponsiveContainer, 
  BarChart, 
  Bar, 
  XAxis, 
  YAxis, 
  Tooltip, 
  CartesianGrid 
} from 'recharts';

export const RevenueChart = ({ data }) => {
  const chartData = Array.isArray(data) ? data : [];
  const onlineTotal = chartData.reduce((sum, row) => sum + Number(row.online || 0), 0);
  const posTotal = chartData.reduce((sum, row) => sum + Number(row.pos || 0), 0);
  const revenueTotal = onlineTotal + posTotal;
  const onlineShare = revenueTotal ? Math.round((onlineTotal / revenueTotal) * 100) : 0;
  const posShare = revenueTotal ? 100 - onlineShare : 0;
  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4 shadow-xl text-slate-100">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-800 pb-3">
        <div>
          <h3 className="font-bold text-sm text-slate-100">Doanh thu theo thời gian</h3>
          <p className="text-xs text-slate-400">Triệu đồng • Phân tách giữa kênh Online B2C &amp; Web POS tại quầy</p>
        </div>
        <div className="flex items-center gap-3 text-xs">
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-blue-600"></span>
            <span className="text-slate-300">B2C Online ({onlineShare}%)</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-cyan-400"></span>
            <span className="text-slate-300">Web POS ({posShare}%)</span>
          </div>
          <span className="px-2 py-0.5 rounded text-[11px] font-mono font-bold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
            Tổng {revenueTotal.toLocaleString('vi-VN')} triệu ₫
          </span>
        </div>
      </div>

      {/* Recharts BarChart */}
      <div className="h-64 w-full">
        {!chartData.length && <p className="pb-2 text-center text-xs text-slate-500">Chưa có dữ liệu trong kỳ đã chọn.</p>}
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={chartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.5} vertical={false} />
            <XAxis dataKey="day" stroke="#94a3b8" fontSize={11} tickLine={false} />
            <YAxis stroke="#94a3b8" fontSize={11} tickLine={false} />
            <Tooltip
              contentStyle={{
                backgroundColor: '#0f172a',
                borderColor: '#334155',
                borderRadius: '0.75rem',
                fontSize: '11px',
                color: '#f8fafc'
              }}
              formatter={(value, name) => [
                `${value} triệu đ`,
                name === 'online' ? 'Online B2C' : 'Web POS'
              ]}
            />
            <Bar dataKey="online" fill="#2563eb" radius={[4, 4, 0, 0]} stackId="a" />
            <Bar dataKey="pos" fill="#06b6d4" radius={[4, 4, 0, 0]} stackId="a" />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
};

export default RevenueChart;
