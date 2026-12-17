using System;
using System.IO;
using System.Threading;

namespace UnitedERP
{
    class Program
    {
        static void Main(string[] args)
        {
            int port = 8090;
            if (args.Length > 0) int.TryParse(args[0], out port);

            string baseDir = AppDomain.CurrentDomain.BaseDirectory;
            if (!Directory.Exists(Path.Combine(baseDir, "web")) && Directory.Exists(Path.Combine(Directory.GetCurrentDirectory(), "web")))
            {
                baseDir = Directory.GetCurrentDirectory();
            }

            var store = new DataStore(baseDir);
            var server = new ApiServer(store, Path.Combine(baseDir, "web"));

            Console.CancelKeyPress += delegate (object sender, ConsoleCancelEventArgs e)
            {
                e.Cancel = true;
                server.Stop();
            };

            server.Start(port);
        }
    }
}
