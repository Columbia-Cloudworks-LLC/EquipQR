interface ScreenshotBlockProps {
  imageUrl: string;
  imageAlt: string;
  title: string;
  description: string;
}

export const ScreenshotBlock = ({ imageUrl, imageAlt, title, description }: ScreenshotBlockProps) => {
  return (
    <figure className="grid items-center gap-5 lg:grid-cols-[3fr_1fr] lg:gap-10">
      <img src={imageUrl} alt={imageAlt} className="w-full h-auto" loading="lazy" />
      <figcaption>
        <h3 className="mb-2 text-lg font-semibold">{title}</h3>
        <p className="text-muted-foreground">{description}</p>
      </figcaption>
    </figure>
  );
};
