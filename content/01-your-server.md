# Module 1: Meet your GPU server

Running a model on the GPU in your own computer is what the [Local AI Learning](https://localai.arshucs.com) workshop covers. Here the work happens on a **server**: a Linux machine with one or more NVIDIA GPUs that you reach over the network. It is where models are served to many users at once. Your server is a GPU pod rented from RunPod: you start it in the box at the top of this lesson, and you remove it when you finish. In this module you look at the server before you put anything on it, and prepare a clean place to work.

```text
this PC               the network               the server
your browser  ------- SSH ------------------>  a Linux shell
the lesson page                                 GPUs, driver, CUDA, disk
```

Every step below runs on the server, not on your PC. The page sends it there for you; if you work by hand, type the same commands in an SSH session.

## 1. Who and where am I?

Ask the machine what it is and who you are on it:

```bash
hostname
whoami
. /etc/os-release && echo "$PRETTY_NAME"
uname -r
```

You should see a hostname, a user name, a Linux distribution and a kernel version. Knowing this first saves time later: package names and paths depend on the distribution.

## 2. Which GPUs does it have?

```bash
nvidia-smi -L
```

One line per GPU, numbered from 0, exactly like on your PC. Now the details you will need for every later decision:

```bash
nvidia-smi --query-gpu=index,name,memory.total,memory.used,driver_version --format=csv
```

Memory decides which models fit. The driver version decides which CUDA versions the software on this server can use:

```bash
nvidia-smi | grep -E "CUDA (UMD )?Version"
```

## 3. How much room is there?

A model server needs CPU threads, RAM to stage the weights, and disk for the model files and the software:

```bash
nproc
free -h
df -h "$HOME"
```

Read the **Avail** column of `free` and of `df`. Models are large: leave at least 20 GB of disk free before you continue.

## 4. What is already installed?

```bash
python3 --version
pip --version
curl --version | head -1
git --version
gcc --version | head -1
```

Everything here is only read. Python 3.11 or newer is needed. `gcc` is a C compiler: the serving software compiles small GPU helper programs when it starts, so a server without one fails later with a confusing message. On Ubuntu, `apt install build-essential` adds it.

## 5. Make a clean place to work

Everything this learning path installs goes in one folder, `nvl`, in your home directory, with its own Python environment. That way nothing touches the system's Python, and removing the folder removes it all.

```bash
mkdir -p "$HOME/nvl"
cd "$HOME/nvl"
python3 -m venv venv
. venv/bin/activate
python --version
pip install --quiet --upgrade pip uv
uv --version
```

`uv` is a fast installer for Python packages. The later modules use it because their packages are several gigabytes.

## 6. Is the GPU usable from Python?

The last check goes one layer up from `nvidia-smi`: can a program in the new environment see the GPU through CUDA? Install the PyTorch library and ask it:

```bash
uv pip install --quiet torch numpy
python -c "import torch; print('torch', torch.__version__); print('cuda available:', torch.cuda.is_available()); print('gpus:', torch.cuda.device_count(), torch.cuda.get_device_name(0))"
```

`cuda available: True` and your GPU's name mean the whole stack works: driver, CUDA and Python.

## What you learned

- how to identify a server, its GPUs, driver, CUDA support and free resources before using it
- how to make one folder with its own Python environment for everything that follows
- how to check that Python can reach the GPU
