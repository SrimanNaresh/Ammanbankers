import Icon from './Icon.jsx';

export default function PageHeader({ title, subtitle, icon, children }) {
  return (
    <section className="hero">
      {icon && <span className="hero-ic"><Icon name={icon} size={20} /></span>}
      <h1>{title}</h1>
      {subtitle && <p>{subtitle}</p>}
      {children && <div className="hero-actions">{children}</div>}
    </section>
  );
}
