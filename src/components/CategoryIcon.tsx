import {
  BookOpen,
  Brush,
  Calculator,
  Code,
  Droplets,
  FlaskConical,
  Flower2,
  Footprints,
  Globe,
  GraduationCap,
  Hand,
  Languages,
  MessagesSquare,
  Music,
  Palette,
  Pencil,
  Scissors,
  Sparkles,
  Target,
  Waves,
  Wind,
  Zap,
  type LucideIcon,
} from 'lucide-react';

const icons: Record<string, LucideIcon> = {
  scissors: Scissors,
  brush: Brush,
  sparkles: Sparkles,
  droplets: Droplets,
  waves: Waves,
  flower: Flower2,
  hand: Hand,
  footprints: Footprints,
  zap: Zap,
  wind: Wind,
  // Eğitim ve Dersler
  graduation: GraduationCap,
  calculator: Calculator,
  flask: FlaskConical,
  book: BookOpen,
  globe: Globe,
  languages: Languages,
  messages: MessagesSquare,
  target: Target,
  pencil: Pencil,
  music: Music,
  code: Code,
  palette: Palette,
};

export const CATEGORY_ICON_OPTIONS = Object.keys(icons);

export function CategoryIcon({ name, className = 'h-5 w-5' }: { name: string; className?: string }) {
  const Icon = icons[name] ?? Sparkles;
  return <Icon className={className} strokeWidth={1.5} />;
}
