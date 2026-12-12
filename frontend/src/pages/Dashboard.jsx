import { useEffect, useState } from 'react';
import { api } from '../api.js';
import Icon from '../components/Icon.jsx';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import { useLang } from '../i18n.jsx';

const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 });
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');

const QUICK = [
  { title: 'User Master', sub: 'Manage login accounts', icon: 'userCog', color: 'slate', to: '/config/users', key: 'config.users' },
  { title: 'Menu Access', sub: 'Grant screen permissions', icon: 'shield', color: 'amber', to: '/config/menu-access', key: 'config.access' },
  { title: 'Company Master', sub: 'Branding and contact details', icon: 'building', color: 'teal', to: '/config/company', key: 'config.company' },
  { title: 'Customer List', sub: 'All registered customers', icon: 'users', color: 'blue', to: '/customers', key: 'customers.list' },
  { title: 'New Jewel Loan', sub: 'Pledge gold and disburse', icon: 'gem', color: 'green', to: '/loans/new', key: 'loans.new' },
  { title: 'Collection Month Wise', sub: 'Collection reports', icon: 'rupee', color: 'red' },
];

function Stat({ label, value, icon, color }) {
  const { t } = useLang();
  return (
    <div className={`stat ${color}`}>
      <div><span>{t(label)}</span><strong>{value}</strong></div>
      <div className="stat-ic"><Icon name={icon} size={18} /></div>
    </div>
  );
}

function Bars({ data }) {
  const { t } = useLang();
  const max = Math.max(1, ...data.flatMap((d) => [d.disbursed, d.collected]));
  return (
    <>
      <div className="legend"><i className="a" />{t('Disbursed')} <i className="b" />{t('Collected')}</div>
      <div className="bars">
        {data.map((d) => (
          <div className="bar-group" key={d.label}>
            <div className="bar-pair">
              <div className="bar a" style={{ height: `${(d.disbursed / max) * 100}%` }} title={`${t('Disbursed')} ${inr(d.disbursed)}`} />
              <div className="bar b" style={{ height: `${(d.collected / max) * 100}%` }} title={`${t('Collected')} ${inr(d.collected)}`} />
            </div>
            <span>{d.label}</span>
          </div>
        ))}
      </div>
    </>
  );
}

export default function Dashboard() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('ops');
  const [qa, setQa] = useState('');
  const { can } = useAuth();
  const { t, lang } = useLang();
  const today = new Date().toLocaleDateString(lang === 'ta' ? 'ta-IN' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

  async function load() {
    setError('');
    try { setData(await api('/dashboard/summary')); } catch (e) { setError(e.message); }
  }
  useEffect(() => { load(); }, []);

  const s = data?.stats || {};
  const v = (x, f = (y) => y) => (data ? f(x ?? 0) : '…');
  const ops = [
    { label: 'New Loans', value: v(s.loansToday), icon: 'gem', color: 'blue' },
    { label: 'Due Today', value: v(s.dueToday), icon: 'clock', color: 'amber' },
    { label: 'Overdue', value: v(s.overdue), icon: 'alert', color: 'red' },
    { label: 'Payments Received', value: v(s.paymentsToday), icon: 'check', color: 'green' },
    { label: 'Closed Today', value: v(s.closedToday), icon: 'check', color: 'teal' },
  ];
  const quick = QUICK.filter((x) => !x.key || can(x.key)).map((x) => ({ ...x, title: t(x.title), sub: t(x.sub) }))
    .filter((x) => (x.title + x.sub).toLowerCase().includes(qa.trim().toLowerCase()));

  return (
    <>
      <section className="hero">
        <h1>{t('Admin Dashboard')}</h1>
        <span className="hero-date"><Icon name="calSmall" size={14} /> {today}</span>
        <p>{t("A branch-wide view of customers, loans, collections and today's operations.")}</p>
      </section>

      {error && <div className="error">{error} <button className="btn sm" onClick={load}>{t('Retry')}</button></div>}

      <div className="dash">
        <div className="dash-main">
          <div className="stats">
            <Stat label="Total Customers" value={v(s.customers)} icon="users" color="blue" />
            <Stat label="Open Loans" value={v(s.openLoans)} icon="gem" color="teal" />
            <Stat label="Outstanding Principal" value={v(s.outstanding, inr)} icon="coins" color="amber" />
            <Stat label="User Accounts" value={v(s.users)} icon="userCog" color="slate" />
            <Stat label="Today's Collection" value={v(s.todayCollection, inr)} icon="rupee" color="green" />
            <Stat label="This Month's Collection" value={v(s.monthCollection, inr)} icon="calendar" color="indigo" />
            <Stat label="Disbursed Today" value={v(s.disbursedToday, inr)} icon="file" color="purple" />
          </div>

          <div className="panel">
            <div className="tabs" role="tablist">
              <button role="tab" className={tab === 'ops' ? 'on' : ''} onClick={() => setTab('ops')}>
                <Icon name="list" size={16} /> {t("Today's Operations")}
              </button>
              <button role="tab" className={tab === 'loans' ? 'on' : ''} onClick={() => setTab('loans')}>
                <Icon name="clock" size={16} /> {t('Recent Loans')} <em>{data ? data.recent.length : 0}</em>
              </button>
              <button role="tab" className={tab === 'trend' ? 'on' : ''} onClick={() => setTab('trend')}>
                <Icon name="chart" size={16} /> {t('Collection Trend')}
              </button>
            </div>

            {tab === 'ops' && (
              <>
                <p className="panel-note">{t('Where every loan stands for today')}</p>
                <div className="ops">
                  {ops.map((o) => (
                    <div className={`op ${o.color}`} key={o.label}>
                      <Icon name={o.icon} size={18} />
                      <strong>{o.value}</strong>
                      <span>{t(o.label)}</span>
                    </div>
                  ))}
                </div>
              </>
            )}

            {tab === 'loans' && (
              data?.recent.length ? (
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>{t('Loan No')}</th><th>{t('Customer')}</th><th className="r">{t('Amount')}</th><th>{t('Loan Date')}</th><th>{t('Due Date')}</th><th>{t('Status')}</th></tr></thead>
                    <tbody>
                      {data.recent.map((l) => (
                        <tr key={l.LoanNo}>
                          <td>{l.LoanNo}</td><td>{l.CustomerName}</td><td className="r">{inr(l.Principal)}</td>
                          <td>{fmtDate(l.LoanDate)}</td><td>{fmtDate(l.DueDate)}</td>
                          <td><span className={`pill ${l.Status.toLowerCase()}`}>{t(l.Status)}</span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <p className="panel-note">{data ? t('No loans yet.') : t('Loading…')}</p>
            )}

            {tab === 'trend' && (data ? <Bars data={data.monthly} /> : <p className="panel-note">{t('Loading…')}</p>)}
          </div>
        </div>

        <aside className="panel quick">
          <h3>{t('Quick Actions')}</h3>
          <div className="qa-search">
            <Icon name="search" size={16} />
            <input placeholder={t('Search actions or pages...')} value={qa} onChange={(e) => setQa(e.target.value)} />
          </div>
          {quick.map((x) => (
            x.to ? (
              <Link className="qa live" to={x.to} key={x.title}>
                <span className={`qa-ic ${x.color}`}><Icon name={x.icon} size={18} /></span>
                <div><strong>{x.title}</strong><small>{x.sub}</small></div>
                <Icon name="arrowR" size={16} className="qa-arrow" />
              </Link>
            ) : (
              <div className="qa" key={x.title} title={t('Coming soon')}>
                <span className={`qa-ic ${x.color}`}><Icon name={x.icon} size={18} /></span>
                <div><strong>{x.title}</strong><small>{x.sub}</small></div>
                <Icon name="arrowR" size={16} className="qa-arrow" />
              </div>
            )
          ))}
          {quick.length === 0 && <p className="panel-note">{t('No actions match.')}</p>}
        </aside>
      </div>
    </>
  );
}
