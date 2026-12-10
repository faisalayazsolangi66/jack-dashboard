import "./globals.css";

export const metadata = {
  title: "Jack's Dashboard — YouTube, Facebook, Jobs & LinkedIn",
  description: "One place for all of Faisal's numbers: YouTube channels, Facebook pages, job search and LinkedIn.",
};

export const viewport = "width=device-width, initial-scale=1";

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
