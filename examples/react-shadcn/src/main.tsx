import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <main className="flex min-h-svh items-center justify-center p-6">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>React + shadcn/ui</CardTitle>
          <CardDescription>The stock shadcn/ui components, nothing custom.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3">
          <Label htmlFor="email">Email</Label>
          <Input id="email" type="email" placeholder="you@example.com" />
          <Button>Continue</Button>
        </CardContent>
      </Card>
    </main>
  </StrictMode>,
);
