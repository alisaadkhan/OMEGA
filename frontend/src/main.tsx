import "./app/lib/zod-jitless";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import App from "./app/App";
import { interceptLinks, upgradeLegacyAddress } from "./app/lib/route";
import "./styles/index.css";

// Clean addresses (owner, 8 Dec): old #/ links become clean before anything reads the address.
upgradeLegacyAddress();
interceptLinks();

const queryClient = new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false } } });

createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={queryClient}>
    <App />
  </QueryClientProvider>,
);
