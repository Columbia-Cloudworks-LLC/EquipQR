import { Maximize2 } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog';

interface ProductPreviewProps {
  image: { imageUrl: string; imageAlt: string };
  title: string;
  priority?: boolean;
}

export function ProductPreview({ image, title, priority = false }: ProductPreviewProps) {
  return (
    <Dialog>
      <DialogTrigger className="product-preview" aria-label={`Enlarge ${title}`}>
        <img src={image.imageUrl} alt={image.imageAlt} loading={priority ? 'eager' : 'lazy'} />
        <span><Maximize2 size={16} aria-hidden /> Enlarge</span>
      </DialogTrigger>
      <DialogContent size="full" className="sm:max-w-7xl p-3 sm:p-5">
        <DialogTitle className="pr-10">{title}</DialogTitle>
        <DialogDescription>
          {title === image.imageAlt ? 'Open the original screenshot to zoom in.' : image.imageAlt}
        </DialogDescription>
        <a href={image.imageUrl} target="_blank" rel="noopener noreferrer" className="text-sm underline underline-offset-4">
          Open full-size image in a new tab
        </a>
        <img className="w-full max-h-[68dvh] object-contain" src={image.imageUrl} alt="" />
      </DialogContent>
    </Dialog>
  );
}
